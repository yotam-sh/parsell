<!--
@component
The Equal view (ADR 0008): a grid of equal tiles in board order, so stocks stay where the user
put them and price ticks never reshuffle the grid. Uses the same tile component as the By
sector view. Below a minimum readable tile size the grid scrolls instead of shrinking further.
-->
<script lang="ts">
	import { flip } from 'svelte/animate';
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import type { ChangeColorPaletteName } from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteStore } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import {
		isReducedMotionPreferred,
		LAYOUT_TRANSITION_MILLISECONDS,
		tileEnterTransition,
		tileExitTransition
	} from '#lib/motion/boardMotion.ts';
	import { layoutEqualGrid } from '#lib/treemap/layoutEqualGrid.ts';
	import InstrumentTile from './InstrumentTile.svelte';
	import type { TileInteractions } from './tileInteractions';

	interface Props {
		profiles: InstrumentProfile[];
		width: number;
		height: number;
		quoteStore: InstrumentQuoteStore;
		clock: PriceClock;
		paletteName: ChangeColorPaletteName;
		interactions: TileInteractions;
		animateLayout: boolean;
		animateTileEntry: boolean;
		boardLabel: string;
	}

	let {
		profiles,
		width,
		height,
		quoteStore,
		clock,
		paletteName,
		interactions,
		animateLayout,
		animateTileEntry,
		boardLabel
	}: Props = $props();

	/** Smallest tile that still fits a ticker, change and status badge comfortably. */
	const MINIMUM_TILE_WIDTH_PX = 88;
	const MINIMUM_TILE_HEIGHT_PX = 64;
	const GRID_GAP_PX = 3;

	const grid = $derived(
		layoutEqualGrid(profiles.length, {
			width,
			height,
			gap: GRID_GAP_PX,
			minimumTileWidth: MINIMUM_TILE_WIDTH_PX,
			minimumTileHeight: MINIMUM_TILE_HEIGHT_PX,
			preferredAspectRatio: 1.5
		})
	);
	const flipDuration = $derived(
		animateLayout && !isReducedMotionPreferred() ? LAYOUT_TRANSITION_MILLISECONDS : 0
	);
</script>

<div class="equal-grid-scroller" style:width="{width}px" style:height="{height}px">
	<div
		class="equal-grid"
		role="list"
		aria-label={boardLabel}
		style:grid-template-columns="repeat({grid.columns}, minmax(0, 1fr))"
		style:grid-auto-rows="{grid.tileHeight}px"
		style:gap="{GRID_GAP_PX}px"
	>
		{#each profiles as profile (profile.instrument_id)}
			<div
				class="tile-slot"
				role="listitem"
				animate:flip={{ duration: flipDuration }}
				in:tileEnterTransition={{ enabled: animateTileEntry }}
				out:tileExitTransition={{ enabled: animateTileEntry }}
			>
				<InstrumentTile
					{profile}
					quoteCell={quoteStore.quoteCellFor(profile.instrument_id)}
					{clock}
					width={grid.tileWidth}
					height={grid.tileHeight}
					{paletteName}
					{interactions}
				/>
			</div>
		{/each}
	</div>
</div>

<style>
	.equal-grid-scroller {
		overflow-y: auto;
		overflow-x: hidden;
	}

	.equal-grid {
		position: relative;
		display: grid;
		align-content: start;
	}

	.tile-slot {
		min-width: 0;
	}
</style>
