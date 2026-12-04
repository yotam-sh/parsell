<!--
@component
The key to the board: the color scale, what dimming and the session icons mean, the status
cues (corner mark, dashed edge), the sector "*", and which markets are open right now. Colors
are sampled from the same scale as tiles.
-->
<script lang="ts">
	import {
		AWAITING_PRICE_TILE_COLORS,
		buildLegendGradientStops,
		FULL_STRENGTH_CHANGE_PERCENT,
		type ChangeColorPaletteName
	} from '#lib/color/changeColorScale.ts';
	import { describeSession } from '#lib/quotes/describeQuote.ts';
	import type { MarketSessionSummaryItem } from '#lib/quotes/summarizeMarketSessions.ts';
	import SessionIcon from './SessionIcon.svelte';

	interface Props {
		paletteName: ChangeColorPaletteName;
		marketSessions: MarketSessionSummaryItem[];
	}

	let { paletteName, marketSessions }: Props = $props();
</script>

<div class="board-legend">
	<div
		class="legend-scale"
		role="img"
		aria-label="Tile color shows the change, full color at plus or minus {FULL_STRENGTH_CHANGE_PERCENT} percent"
	>
		<span class="numeric">−{FULL_STRENGTH_CHANGE_PERCENT}%</span>
		<span
			class="scale-bar"
			style:background="linear-gradient(to right, {buildLegendGradientStops(paletteName)})"
		></span>
		<span class="numeric">+{FULL_STRENGTH_CHANGE_PERCENT}%</span>
	</div>
	<span class="legend-item">
		<span class="dimmed-swatch" style:background={AWAITING_PRICE_TILE_COLORS.fillHex}></span>
		Dimmed: outside regular hours
	</span>
	<span class="legend-item"><SessionIcon session="pre_market" /> Pre-market</span>
	<span class="legend-item"><SessionIcon session="post_market" /> After hours</span>
	<span class="legend-item"><SessionIcon session="overnight" /> Overnight</span>
	<span class="legend-item">
		<span class="cue-swatch corner-mark-swatch" aria-hidden="true"></span>
		Delayed by its source, or End of day: only the last official close
	</span>
	<span class="legend-item">
		<span class="cue-swatch dashed-edge-swatch" aria-hidden="true"></span>
		Stale: no new price for longer than expected
	</span>
	<span class="legend-item">
		<span class="asterisk" aria-hidden="true">*</span>
		Sector mixes open and closed markets; closed ones count their last session
	</span>
	{#if marketSessions.length > 0}
		<p class="market-sessions">
			{#each marketSessions as item, index (item.session)}
				{#if index > 0}<span class="separator" aria-hidden="true">·</span>{/if}
				<span>{item.exchangeNames.join(', ')}: {describeSession(item.session).toLowerCase()}</span>
			{/each}
		</p>
	{/if}
</div>

<style>
	.board-legend {
		flex: 1 1 24rem;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 1rem;
		font-size: 0.75rem;
		color: var(--text-muted-color);
	}

	.legend-scale,
	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		white-space: nowrap;
	}

	.scale-bar {
		width: 7rem;
		height: 0.55rem;
		border-radius: 3px;
	}

	.dimmed-swatch {
		width: 0.8rem;
		height: 0.8rem;
		border-radius: 2px;
		border: 1px solid var(--panel-border-color);
	}

	/* Miniature tiles drawn like the real cues (InstrumentTile.svelte). */
	.cue-swatch {
		position: relative;
		flex: none;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 2px;
		background: var(--control-selected-background-color);
		color: var(--text-color);
	}

	.corner-mark-swatch::after {
		content: '';
		position: absolute;
		top: 0;
		right: 0;
		width: 6px;
		height: 6px;
		background: currentColor;
		clip-path: polygon(0 0, 100% 0, 100% 100%);
	}

	.dashed-edge-swatch {
		border: 2px dashed currentColor;
	}

	.asterisk {
		color: var(--text-color);
		font-weight: 600;
	}

	.numeric {
		font-variant-numeric: tabular-nums;
	}

	.market-sessions {
		margin: 0;
		color: var(--text-color);
	}

	.separator {
		margin-inline: 0.5em;
	}
</style>
