<!--
@component
The By sector view (ADR 0008): a squarified treemap grouped by sector, tile area by the square
root of market cap (median stand-in when unknown), sector headers with the area-weighted
average of the moves shown. Tiles are
absolutely positioned DOM elements; after an add or remove they glide to their new places.
A header whose average mixes open and closed markets is marked "*"; the mark is a button that
opens the explanation, so it works by keyboard and touch (the legend explains it too).
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import {
		resolveChangeTextHex,
		type ChangeColorPaletteName
	} from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteStore } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { tileEnterTransition, tileExitTransition } from '#lib/motion/boardMotion.ts';
	import { formatChangePercent } from '#lib/quotes/describeQuote.ts';
	import { fitSectorHeader } from '#lib/treemap/fitSectorHeader.ts';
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
	const GROUP_HEADER_HEIGHT_PX = 26;
	/** The header's font size (0.875rem), for estimating what fits. */
	const GROUP_HEADER_FONT_PX = 14;

	const layout = $derived(
		layoutTreemapTiles(profiles, {
			width,
			height,
			groupHeaderHeight: GROUP_HEADER_HEIGHT_PX,
			// Sectors sit apart more than tiles do, so the groups read before the tiles.
			groupGap: 8,
			tileGap: 3,
			minimumHeaderGroupWidth: 64
		})
	);

	/**
	 * The size each tile's labels were last fitted to. While tiles glide after an add or remove,
	 * existing tiles keep these sizes, so the change's first frame moves tiles without also
	 * refitting every tile's text; the labels refit once, when the glide ends (ADR 0005 budget).
	 * New tiles fit their own size at once. A plain variable, not state: it only remembers.
	 *
	 * The derived below writes it, which is safe: a plain variable has no readers to invalidate
	 * (Svelte only forbids writing state in a derived), and the write is a pure function of the
	 * same inputs (layout and animateLayout), so a rerun records the same sizes. An `$effect`
	 * would record them only after the render, one frame too late for the next glide.
	 */
	let settledLabelSizes = new Map<string, { width: number; height: number }>();
	const labelSizes = $derived.by(() => {
		const currentSizes = new Map(
			layout.tiles.map((tile) => [tile.instrumentId, { width: tile.width, height: tile.height }])
		);
		if (!animateLayout) {
			settledLabelSizes = currentSizes;
			return currentSizes;
		}
		return new Map(
			[...currentSizes].map(([instrumentId, size]) => [
				instrumentId,
				settledLabelSizes.get(instrumentId) ?? size
			])
		);
	});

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

	const GROUP_CHANGE_EXPLANATION =
		'Average move of the tiles in this sector, weighted by tile size.';
	const MIXED_MARKETS_EXPLANATION =
		"It mixes open and closed markets: closed ones count with their last session's move.";
</script>

<div
	class="sector-treemap"
	class:animate-layout={animateLayout}
	style:width="{width}px"
	style:height="{height}px"
>
	{#each layout.groups as group, groupIndex (group.groupName)}
		{#if group.headerVisible}
			{@const summary = summarizeGroup(group)}
			{@const changeText =
				summary.changePercent === null ? '' : formatChangePercent(summary.changePercent)}
			{@const changeTextColor =
				summary.changePercent === null
					? undefined
					: resolveChangeTextHex(Number(summary.changePercent.toFixed(2)), paletteName)}
			{@const headerFit = fitSectorHeader({
				width: group.width,
				name: group.groupName,
				changeTextLength: changeText.length + (summary.mixesOpenAndClosedMarkets ? 1 : 0),
				fontPx: GROUP_HEADER_FONT_PX
			})}
			<div
				class="sector-header"
				class:compact={headerFit.compact}
				title={GROUP_CHANGE_EXPLANATION}
				style:transform="translate({group.x}px, {group.y}px)"
				style:width="{group.width}px"
				style:height="{GROUP_HEADER_HEIGHT_PX}px"
			>
				<span class="sector-name">{headerFit.label}</span>
				{#if !headerFit.showChange}
					<!-- Too narrow for the change beside the name: the name alone reads better. -->
				{:else if summary.mixesOpenAndClosedMarkets}
					{@const noteId = `sector-note-${groupIndex}`}
					<button
						type="button"
						class="sector-change mixed-markets-button"
						popovertarget={noteId}
						style:color={changeTextColor}
						style:anchor-name="--{noteId}"
					>
						{changeText}*<span class="visually-hidden">, mixes open and closed markets</span>
					</button>
					<div id={noteId} class="sector-note" popover="auto" style:position-anchor="--{noteId}">
						{group.groupName}: {GROUP_CHANGE_EXPLANATION}
						{MIXED_MARKETS_EXPLANATION}
					</div>
				{:else}
					<span class="sector-change" style:color={changeTextColor}>{changeText}</span>
				{/if}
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
					width={labelSizes.get(tile.instrumentId)?.width ?? tile.width}
					height={labelSizes.get(tile.instrumentId)?.height ?? tile.height}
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

	/* Sector headers: the name, then the sector's own change in its side's text hue. */
	.sector-header {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 0.5rem;
		padding: 0 2px 4px;
		font-size: 0.875rem;
		line-height: 1;
		color: var(--text-color);
		white-space: nowrap;
		overflow: hidden;
	}

	/* No form of the name fits at full size: a step smaller instead of an ellipsis. */
	.sector-header.compact {
		font-size: 0.75rem;
	}

	.sector-name {
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: 600;
		letter-spacing: -0.005em;
	}

	.sector-change {
		flex: none;
		color: var(--text-muted-color);
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.mixed-markets-button {
		height: 100%;
		margin: 0 -4px 0 0;
		padding: 0 4px;
		border: 0;
		border-radius: 3px;
		background: transparent;
		font: inherit;
		line-height: 1;
		cursor: pointer;
	}

	.mixed-markets-button:hover {
		text-decoration: underline dotted;
		text-underline-offset: 0.2em;
	}

	.mixed-markets-button:focus-visible {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: -2px;
	}

	.sector-note {
		max-width: 18rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--panel-border-color);
		border-radius: var(--radius-medium);
		background: var(--raised-background-color);
		box-shadow: var(--shadow-raised);
		color: var(--text-color);
		font-size: 0.8125rem;
		line-height: 1.4;
		white-space: normal;
	}

	/* Below its "*" where anchor positioning exists; centered (the popover default) elsewhere. */
	@supports (position-area: bottom) {
		.sector-note {
			margin: 4px 0 0;
			position-area: bottom span-left;
			position-try-fallbacks: flip-block, flip-inline;
		}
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
