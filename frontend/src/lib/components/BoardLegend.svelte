<!--
@component
The key to the board, in the board card's footer: the color scale, what dimming and the session
icons mean, the status cues (corner mark, dashed edge) and the sector "*". Colors are sampled
from the same scale as tiles. Which markets are open is said in the board's heading. The gray
"No price" tile is deliberately absent: it is not a value on the scale, and the note above the
board explains it whenever such tiles are shown.
-->
<script lang="ts">
	import {
		AWAITING_PRICE_TILE_COLORS,
		buildLegendGradientStops,
		FULL_STRENGTH_CHANGE_PERCENT,
		type ChangeColorPaletteName
	} from '#lib/color/changeColorScale.ts';
	import SessionIcon from './SessionIcon.svelte';

	interface Props {
		paletteName: ChangeColorPaletteName;
	}

	let { paletteName }: Props = $props();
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
		Delayed, or End of day (last close)
	</span>
	<span class="legend-item">
		<span class="cue-swatch dashed-edge-swatch" aria-hidden="true"></span>
		Stale: price overdue
	</span>
	<span class="legend-item">
		<span class="asterisk" aria-hidden="true">*</span>
		Sector mixes open and closed markets
	</span>
</div>

<style>
	.board-legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem 0.9rem;
		font-size: 0.75rem;
		line-height: 1.3;
		color: var(--text-muted-color);
	}

	.legend-scale,
	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		white-space: nowrap;
	}

	.legend-scale {
		color: var(--text-color);
	}

	.scale-bar {
		width: 6.5rem;
		height: 0.5rem;
		border-radius: 999px;
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.06);
	}

	/* Shaped like a miniature tile (wider than tall), like the board note's gray swatch, so
	   it reads as a sample of the tiles rather than as a checkbox. The faint outline stays:
	   the dimmed fill is dark and would otherwise sink into the card. */
	.dimmed-swatch {
		width: 1.1rem;
		height: 0.75rem;
		border-radius: 3px;
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12);
	}

	/* Miniature tiles drawn like the real cues (InstrumentTile.svelte). */
	.cue-swatch {
		position: relative;
		flex: none;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 3px;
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

	@media (max-width: 640px) {
		.legend-item {
			white-space: normal;
		}
	}
</style>
