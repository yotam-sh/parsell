<!--
@component
The By sector view (ADR 0008): a squarified treemap grouped by sector, tile area by the square
root of market cap (median stand-in when unknown), sector headers with the area-weighted
average of the moves shown. Tiles are
absolutely positioned DOM elements; after an add or remove they glide to their new places.
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import type { ChangeColorPaletteName } from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteStore } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { tileEnterTransition, tileExitTransition } from '#lib/motion/boardMotion.ts';
	import { formatChangePercent } from '#lib/quotes/describeQuote.ts';
	import {
		layoutTreemapTiles,
		summarizeGroupChange,
		type GroupChangeSummary,
		type PositionedGroup
	} from '#lib/treemap/layoutTreemapTiles.ts';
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
		/** Glide tiles to new positions (set briefly after an add or remove, not on resize). */
		animateLayout: boolean;
		/** Animate tiles entering and leaving (off for the first render). */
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

	/** Header strip height; groups too small for it get none (the tooltip names the sector). */
	const GROUP_HEADER_HEIGHT_PX = 20;

	const layout = $derived(
		layoutTreemapTiles(profiles, {
			width,
			height,
			groupHeaderHeight: GROUP_HEADER_HEIGHT_PX,
			groupGap: 4,
			tileGap: 2,
			minimumHeaderGroupWidth: 64
		})
	);

	function summarizeGroup(group: PositionedGroup): GroupChangeSummary {
		return summarizeGroupChange(
			group.members.map((member) => {
				const quote = quoteStore.quoteCellFor(member.instrumentId).quote;
				return {
					areaWeight: member.areaWeight,
					changePercent: quote?.change_percent,
					marketIsOpen: quote === undefined ? undefined : quote.session !== 'closed'
				};
			})
		);
	}

	/** Explains the header number; says so when it blends open and closed markets. */
	function groupChangeExplanation(summary: GroupChangeSummary): string {
		const explanation = 'Average move of the tiles in this sector, weighted by tile size.';
		return summary.mixesOpenAndClosedMarkets
			? `${explanation} It mixes open and closed markets: closed ones count with their last session's move.`
			: explanation;
	}
</script>

<div
	class="sector-treemap"
	class:animate-layout={animateLayout}
	style:width="{width}px"
	style:height="{height}px"
>
	{#each layout.groups as group (group.groupName)}
		{#if group.headerVisible}
			{@const summary = summarizeGroup(group)}
			<div
				class="sector-header"
				title={groupChangeExplanation(summary)}
				style:transform="translate({group.x}px, {group.y}px)"
				style:width="{group.width}px"
				style:height="{GROUP_HEADER_HEIGHT_PX}px"
			>
				<span class="sector-name">{group.groupName}</span>
				<span class="sector-change">
					{summary.changePercent === null
						? ''
						: formatChangePercent(summary.changePercent)}{summary.mixesOpenAndClosedMarkets
						? '*'
						: ''}
				</span>
			</div>
		{/if}
	{/each}
	<div class="tile-list" role="list" aria-label={boardLabel}>
		{#each layout.tiles as tile (tile.instrumentId)}
			<div
				class="tile-slot"
				role="listitem"
				style:transform="translate({tile.x}px, {tile.y}px)"
				style:width="{tile.width}px"
				style:height="{tile.height}px"
				in:tileEnterTransition={{ enabled: animateTileEntry }}
				out:tileExitTransition={{ enabled: animateTileEntry }}
			>
				<InstrumentTile
					profile={tile.instrument}
					quoteCell={quoteStore.quoteCellFor(tile.instrumentId)}
					{clock}
					width={tile.width}
					height={tile.height}
					{paletteName}
					{interactions}
				/>
			</div>
		{/each}
	</div>
</div>

<style>
	.sector-treemap {
		position: relative;
		overflow: hidden;
	}

	.tile-slot,
	.sector-header {
		position: absolute;
		left: 0;
		top: 0;
	}

	.sector-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0 4px;
		font-size: 0.75rem;
		line-height: 1;
		color: var(--text-color);
		white-space: nowrap;
		overflow: hidden;
	}

	.sector-name {
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: 600;
	}

	.sector-change {
		flex: none;
		color: var(--text-muted-color);
		font-variant-numeric: tabular-nums;
	}

	/* Re-layout after an add or remove: tiles glide to their new rectangles. */
	.animate-layout .tile-slot,
	.animate-layout .sector-header {
		transition:
			transform 240ms cubic-bezier(0.2, 0, 0, 1),
			width 240ms cubic-bezier(0.2, 0, 0, 1),
			height 240ms cubic-bezier(0.2, 0, 0, 1);
	}

	@media (prefers-reduced-motion: reduce) {
		.animate-layout .tile-slot,
		.animate-layout .sector-header {
			transition: none;
		}
	}
</style>
