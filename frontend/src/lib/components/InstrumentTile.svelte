<!--
@component
One instrument's tile, shared by both views (ADR 0005, 0008). It fills the slot its view
positions, and reads only its own live quote cell, so a price tick re-renders this tile alone.

What it shows, honestly:
- Fill color from the server's `change_percent` (never re-derived), dimmed outside the regular
  session; text color chosen for at least 4.5:1 contrast.
- A session icon for pre-market, after hours and overnight.
- A status cue on any tile whose price is not live, whatever its size: a dashed inner edge when
  stale, a corner mark when delayed or end-of-day by design. A status badge spells it out when
  it fits, and the tile's accessible name always says it.
- Ticker, change, price and name as space allows; tiny tiles show details on hover or focus.

Keyboard: Enter or Space opens the tile menu, Delete or Backspace removes the tile.
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import {
		AWAITING_PRICE_TILE_COLORS,
		resolvePriceMoveRingHex,
		resolveTileColors,
		type ChangeColorPaletteName
	} from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteCell } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { choosePriceStatusCue, classifyPriceStatus } from '#lib/quotes/classifyPriceStatus.ts';
	import {
		buildTileAccessibleLabel,
		describePriceStatusBadge,
		describeSessionIcon,
		formatChangePercent,
		formatPrice
	} from '#lib/quotes/describeQuote.ts';
	import { fitTileLabels } from '#lib/treemap/fitTileLabels.ts';
	import SessionIcon from './SessionIcon.svelte';
	import type { TileInteractions } from './tileInteractions';

	interface Props {
		profile: InstrumentProfile;
		quoteCell: InstrumentQuoteCell;
		clock: PriceClock;
		/** Tile size in CSS pixels, for label fitting. */
		width: number;
		height: number;
		paletteName: ChangeColorPaletteName;
		interactions: TileInteractions;
	}

	let { profile, quoteCell, clock, width, height, paletteName, interactions }: Props = $props();

	const quote = $derived(quoteCell.quote);
	const priceStatus = $derived(
		quote ? classifyPriceStatus(quote, clock.nowMilliseconds) : undefined
	);
	// Plain strings from here on: a clock tick that leaves them unchanged touches no DOM.
	const statusKind = $derived(priceStatus?.kind ?? 'awaiting');
	const statusBadgeText = $derived(priceStatus ? describePriceStatusBadge(priceStatus) : null);
	const statusCue = $derived(priceStatus ? choosePriceStatusCue(priceStatus) : null);
	const accessibleLabel = $derived(buildTileAccessibleLabel(profile, quote, priceStatus));
	const changeText = $derived(quote ? formatChangePercent(quote.change_percent) : '');
	const priceText = $derived(quote ? formatPrice(quote.last_price, quote.currency_code) : '');
	const colors = $derived(
		quote
			? resolveTileColors(quote.change_percent, quote.session, paletteName)
			: AWAITING_PRICE_TILE_COLORS
	);
	const hasSessionIcon = $derived(quote ? describeSessionIcon(quote.session) !== null : false);
	const labelFit = $derived(
		fitTileLabels({
			width,
			height,
			tickerLength: profile.ticker.length,
			changeTextLength: changeText.length,
			priceTextLength: priceText.length,
			statusBadgeLength: statusBadgeText?.length ?? 0,
			hasSessionIcon,
			hasStatusCue: statusCue !== null
		})
	);
	const recentPriceMove = $derived(quoteCell.recentPriceMove);
	const isDescribed = $derived(interactions.describedInstrumentId === profile.instrument_id);
	const isMenuOpen = $derived(interactions.actionsInstrumentId === profile.instrument_id);

	let tileElement: HTMLButtonElement | undefined = $state();

	function pointerOf(event: PointerEvent | MouseEvent) {
		return { x: event.clientX, y: event.clientY };
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault();
			interactions.removeInstrument(profile.instrument_id);
		}
	}
</script>

<button
	bind:this={tileElement}
	type="button"
	class="instrument-tile"
	data-instrument-id={profile.instrument_id}
	data-status={statusKind}
	data-session={quote?.session ?? 'awaiting'}
	aria-label={accessibleLabel}
	aria-describedby={isDescribed ? interactions.tooltipElementId : undefined}
	aria-haspopup="dialog"
	aria-expanded={isMenuOpen}
	style:background-color={colors.fillHex}
	style:color={colors.textHex}
	style:--status-badge-backing-color={colors.statusBadgeBackingHex}
	style:--status-badge-text-color={colors.statusBadgeTextHex}
	style:--ticker-font-size="{labelFit.tickerFontPx.toFixed(1)}px"
	style:--detail-font-size="{labelFit.detailFontPx.toFixed(1)}px"
	onpointerenter={(event) => {
		if (tileElement) interactions.showDetails(profile.instrument_id, tileElement, pointerOf(event));
	}}
	onpointermove={(event) => interactions.followPointer(pointerOf(event))}
	onpointerleave={() => interactions.hideDetails(profile.instrument_id)}
	onfocus={() => {
		if (tileElement) interactions.showDetails(profile.instrument_id, tileElement, null);
	}}
	onblur={() => interactions.hideDetails(profile.instrument_id)}
	onclick={(event) => {
		// A keyboard "click" (Enter, Space) has no pointer position: anchor to the tile instead.
		const pointer = event.detail > 0 ? pointerOf(event) : null;
		if (tileElement) interactions.openActions(profile.instrument_id, tileElement, pointer);
	}}
	oncontextmenu={(event) => {
		event.preventDefault();
		if (tileElement) interactions.openActions(profile.instrument_id, tileElement, pointerOf(event));
	}}
	onkeydown={handleKeydown}
>
	{#if recentPriceMove}
		{#key recentPriceMove.sequence}
			<span
				class="price-move-ring"
				style:--price-move-ring-color={resolvePriceMoveRingHex(
					recentPriceMove.direction,
					paletteName
				)}
				aria-hidden="true"
			></span>
		{/key}
	{/if}
	{#if labelFit.showStatusCue && statusCue}
		<!-- Drawn on the edge, not in the text, so it survives the smallest tile (ADR 0008). -->
		<span
			class="status-cue status-cue-{statusCue}"
			data-status-cue={statusCue}
			style:--status-corner-mark-size="{labelFit.statusCornerMarkPx.toFixed(1)}px"
			aria-hidden="true"
		></span>
	{/if}
	{#if labelFit.showTicker}
		<span class="tile-labels" aria-hidden="true">
			<span class="ticker">
				{profile.ticker}
				{#if labelFit.showSessionIcon && quote}<SessionIcon session={quote.session} />{/if}
			</span>
			{#if labelFit.showChange}
				{#key changeText}
					<!-- Re-created on every change, so its arrival animation replays (CSS only: cheap). -->
					<span
						class="change"
						class:arrived-moving-up={recentPriceMove?.direction === 'up'}
						class:arrived-moving-down={recentPriceMove?.direction === 'down'}
					>
						{changeText}
					</span>
				{/key}
			{/if}
			{#if labelFit.showStatusBadge && statusBadgeText}
				<span class="status-badge status-{statusKind}">{statusBadgeText}</span>
			{/if}
			{#if labelFit.showPrice}
				<span class="price">{priceText}</span>
			{/if}
			{#if labelFit.showName}
				<span class="name">{profile.name}</span>
			{/if}
		</span>
	{/if}
</button>

<style>
	.instrument-tile {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		margin: 0;
		padding: 4px;
		border: 0;
		border-radius: 3px;
		font: inherit;
		text-align: center;
		overflow: hidden;
		cursor: pointer;
		contain: strict;
		transition: background-color 400ms ease-out;
	}

	.instrument-tile:focus-visible {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: -2px;
		z-index: 1;
	}

	.tile-labels {
		display: flex;
		flex-direction: column;
		align-items: center;
		min-width: 0;
		max-width: 100%;
		line-height: 1.2;
		font-variant-numeric: tabular-nums;
	}

	.ticker {
		display: inline-flex;
		align-items: center;
		gap: 0.25em;
		font-size: var(--ticker-font-size);
		font-weight: 650;
		letter-spacing: 0.01em;
		white-space: nowrap;
	}

	.change,
	.price,
	.name {
		font-size: var(--detail-font-size);
		white-space: nowrap;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Every line uses the tile's text color at full opacity: the contrast tests cover it. */
	.change {
		font-weight: 600;
	}

	/*
	 * The badge sits on a darker step of the tile's own color; both colors come from the color
	 * scale, whose tests check the badge text for 4.5:1 on every fill.
	 */
	.status-badge {
		margin: 0.15em 0;
		padding: 0.05em 0.4em;
		border: 1px solid transparent;
		border-radius: 0.6em;
		background: var(--status-badge-backing-color);
		color: var(--status-badge-text-color);
		font-size: var(--detail-font-size);
		line-height: 1.3;
		white-space: nowrap;
	}

	/* Stale must read differently from "delayed by design" even without color: dashed edge. */
	.status-stale {
		border: 1px dashed currentColor;
		font-weight: 600;
	}

	.status-end_of_day {
		border-color: currentColor;
	}

	/*
	 * Status cues, in the tile's text color (at least 4.5:1 on the fill). The dashed edge sits in
	 * the 4 px padding; the corner mark (5 to 10 px) can reach past it into the top-right corner,
	 * where centered labels rarely reach, so it does not cover them in practice.
	 */
	.status-cue {
		position: absolute;
		pointer-events: none;
	}

	/* Stale: the tile's edge is broken, like the stale badge. */
	.status-cue-dashed_edge {
		inset: 1px;
		border: 2px dashed currentColor;
		border-radius: 2px;
	}

	/* Delayed or end of day by design: a folded corner. */
	.status-cue-corner_mark {
		top: 0;
		right: 0;
		width: var(--status-corner-mark-size);
		height: var(--status-corner-mark-size);
		background: currentColor;
		clip-path: polygon(0 0, 100% 0, 100% 100%);
	}

	/* The tint that shows which price just moved: a ring, so it never lowers text contrast. */
	.price-move-ring {
		position: absolute;
		inset: 0;
		border: 2px solid var(--price-move-ring-color);
		border-radius: inherit;
		opacity: 0;
		pointer-events: none;
		animation: price-move-ring-fade 900ms ease-out;
	}

	@keyframes price-move-ring-fade {
		from {
			opacity: 0.9;
		}
		to {
			opacity: 0;
		}
	}

	/* A changed number slides in a few pixels in the direction of the move. */
	.arrived-moving-up {
		animation: number-arrives-from-below 180ms cubic-bezier(0.2, 0, 0, 1);
	}

	.arrived-moving-down {
		animation: number-arrives-from-above 180ms cubic-bezier(0.2, 0, 0, 1);
	}

	@keyframes number-arrives-from-below {
		from {
			opacity: 0.4;
			translate: 0 0.35em;
		}
	}

	@keyframes number-arrives-from-above {
		from {
			opacity: 0.4;
			translate: 0 -0.35em;
		}
	}

	/* Reduced motion: nothing moves. The price-move ring stays: a color fade, no movement. */
	@media (prefers-reduced-motion: reduce) {
		.instrument-tile {
			transition: none;
		}

		.arrived-moving-up,
		.arrived-moving-down {
			animation: none;
		}
	}
</style>
