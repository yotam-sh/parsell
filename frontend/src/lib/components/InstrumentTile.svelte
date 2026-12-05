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
- A known stock the server has no price for keeps its place and size as a gray tile (tokens
  `--unpriced-tile-*` in app.css) with its ticker and "No price"; its first quote turns it into
  an ordinary tile (ADR 0008, amendment of 2026-12-05).
- A brief flash when its price moves: a ring in a light step of the move's hue (never over the
  text), and the change slides in from the direction of the move. With reduced motion only the
  ring's color fade remains (`data-motion="reduced"`).

Keyboard: Enter or Space opens the tile menu, Delete or Backspace removes the tile.
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import {
		AWAITING_PRICE_TILE_COLORS,
		resolvePriceFlashHex,
		resolveTileColors,
		type ChangeColorPaletteName
	} from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteCell } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { isReducedMotionPreferred } from '#lib/motion/boardMotion.ts';
	import { choosePriceStatusCue, classifyPriceStatus } from '#lib/quotes/classifyPriceStatus.ts';
	import {
		buildTileAccessibleLabel,
		buildUnpricedTileAccessibleLabel,
		describePriceStatusBadge,
		describeSessionIcon,
		formatChangePercent,
		formatPrice,
		NO_PRICE_TILE_TEXT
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
	/** Known, but the server has no price for it right now: a gray "No price" tile. */
	const isUnpriced = $derived(!quote && quoteCell.isUnpriced);
	const priceStatus = $derived(
		quote ? classifyPriceStatus(quote, clock.nowMilliseconds) : undefined
	);
	// Plain strings from here on: a clock tick that leaves them unchanged touches no DOM.
	const statusKind = $derived(priceStatus?.kind ?? (isUnpriced ? 'unpriced' : 'awaiting'));
	const statusBadgeText = $derived(priceStatus ? describePriceStatusBadge(priceStatus) : null);
	const statusCue = $derived(priceStatus ? choosePriceStatusCue(priceStatus) : null);
	const accessibleLabel = $derived(
		isUnpriced
			? buildUnpricedTileAccessibleLabel(profile)
			: buildTileAccessibleLabel(profile, quote, priceStatus)
	);
	/** The change, or "No price" in its place on an unpriced tile. */
	const changeText = $derived(
		quote ? formatChangePercent(quote.change_percent) : isUnpriced ? NO_PRICE_TILE_TEXT : ''
	);
	const priceText = $derived(quote ? formatPrice(quote.last_price, quote.currency_code) : '');
	/** `null` for an unpriced tile: its gray and its text come from app.css tokens instead. */
	const colors = $derived(
		quote
			? resolveTileColors(quote.change_percent, quote.session, paletteName)
			: isUnpriced
				? null
				: AWAITING_PRICE_TILE_COLORS
	);
	const hasSessionIcon = $derived(quote ? describeSessionIcon(quote.session) !== null : false);
	const labelFit = $derived(
		fitTileLabels({
			width,
			height,
			tickerLength: profile.ticker.length,
			changeTextLength: changeText.length,
			changeIsWords: isUnpriced,
			priceTextLength: priceText.length,
			statusBadgeLength: statusBadgeText?.length ?? 0,
			hasSessionIcon,
			hasStatusCue: statusCue !== null,
			nameLength: profile.name.length
		})
	);
	const recentPriceMove = $derived(quoteCell.recentPriceMove);
	/** Movement (the sliding change) only when the viewer has not asked for reduced motion. */
	const motionAllowed = $derived(!isReducedMotionPreferred());
	/** Small tiles get a tighter corner, so the radius never eats into a sliver. */
	const isCompact = $derived(Math.min(width, height) < 40);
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
	class:compact={isCompact}
	data-instrument-id={profile.instrument_id}
	data-status={statusKind}
	data-session={quote?.session ?? 'unknown'}
	data-motion={motionAllowed ? 'full' : 'reduced'}
	data-text-tone={colors?.textTone ?? 'light'}
	aria-label={accessibleLabel}
	aria-describedby={isDescribed ? interactions.tooltipElementId : undefined}
	aria-haspopup="dialog"
	aria-expanded={isMenuOpen}
	style:background-color={colors?.fillHex}
	style:color={colors?.textHex}
	style:--status-badge-backing-color={colors?.statusBadgeBackingHex}
	style:--status-badge-text-color={colors?.statusBadgeTextHex}
	style:--ticker-font-size="{labelFit.tickerFontPx}px"
	style:--detail-font-size="{labelFit.detailFontPx}px"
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
				class="price-flash"
				data-price-flash={recentPriceMove.direction}
				style:--price-flash-color={resolvePriceFlashHex(recentPriceMove.direction, paletteName)}
				aria-hidden="true"
			></span>
		{/key}
	{/if}
	{#if labelFit.showStatusCue && statusCue}
		<!-- Drawn on the edge, not in the text, so it survives the smallest tile (ADR 0008). -->
		<span
			class="status-cue status-cue-{statusCue}"
			data-status-cue={statusCue}
			style:--status-corner-mark-size="{labelFit.statusCornerMarkPx}px"
			aria-hidden="true"
		></span>
	{/if}
	{#if labelFit.showTicker}
		<span
			class="tile-labels"
			class:change-beside-ticker={labelFit.changeBesideTicker}
			aria-hidden="true"
		>
			<span class="ticker">
				{profile.ticker}
				{#if labelFit.showSessionIcon && quote}<SessionIcon session={quote.session} />{/if}
			</span>
			{#if labelFit.showChange}
				{#key changeText}
					<!-- Re-created on every change, so its arrival animation replays (CSS only: cheap). -->
					<span
						class="change"
						class:no-price={isUnpriced}
						class:arrived-moving-up={motionAllowed && recentPriceMove?.direction === 'up'}
						class:arrived-moving-down={motionAllowed && recentPriceMove?.direction === 'down'}
					>
						{changeText}
					</span>
				{/key}
			{/if}
			{#if labelFit.showStatusBadge && statusBadgeText}
				<span class="status-badge status-{statusKind}">{statusBadgeText}</span>
			{/if}
			{#if labelFit.showPrice && priceText}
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
		border-radius: 6px;
		font: inherit;
		text-align: center;
		overflow: hidden;
		cursor: pointer;
		contain: strict;
		/*
		 * A faint top highlight and hairline give the tile a surface, and a tight drop shadow
		 * raises it off the darker board tray, all without touching its fill color (the contrast
		 * tests measure the flat fill).
		 */
		box-shadow:
			inset 0 1px 0 rgb(255 255 255 / 0.1),
			inset 0 0 0 1px rgb(255 255 255 / 0.04),
			0 1px 2px rgb(0 0 0 / 0.45);
		transition:
			background-color 400ms ease-out,
			box-shadow var(--duration-quick) var(--ease-out);
	}

	/*
	 * Shading for depth: the lower part of the tile darkens slightly. Only under light text,
	 * where darkening can only raise the contrast the tests measure on the flat fill.
	 */
	.instrument-tile[data-text-tone='light'] {
		background-image: linear-gradient(to bottom, rgb(0 0 0 / 0), rgb(0 0 0 / 0.17));
	}

	.instrument-tile.compact {
		border-radius: 3px;
	}

	/*
	 * Known, but no price right now: the gray from app.css, the same in both palettes. Its text
	 * tokens are checked for 4.5:1 by uiColorTokens.test.ts, which also checks that the gray
	 * stays clearly apart from the flat-move neutral, the dimmed one and every move's color.
	 */
	.instrument-tile[data-status='unpriced'] {
		background-color: var(--unpriced-tile-background-color);
		color: var(--unpriced-tile-text-color);
	}

	.instrument-tile:hover {
		box-shadow:
			inset 0 1px 0 rgb(255 255 255 / 0.1),
			inset 0 0 0 2px rgb(255 255 255 / 0.55),
			0 1px 2px rgb(0 0 0 / 0.45);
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

	/* A wide, short tile: the change on the ticker's line (fitTileLabels decides). */
	.tile-labels.change-beside-ticker {
		flex-direction: row;
		align-items: baseline;
		gap: 0.3em;
	}

	/* The session icon names the session; smaller than the ticker so it qualifies, not shouts. */
	.ticker :global(.session-icon) {
		width: 0.75em;
		height: 0.75em;
	}

	.ticker {
		display: inline-flex;
		align-items: center;
		gap: 0.3em;
		font-size: var(--ticker-font-size);
		font-weight: 650;
		letter-spacing: -0.01em;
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

	/*
	 * Every line uses the tile's text color at full opacity (the contrast tests cover it); the
	 * hierarchy comes from size and weight: ticker, then the change, then a smaller tier for
	 * price and name (never below 11 px; fitTileLabels' width estimates use the larger size).
	 */
	.change {
		font-weight: 600;
	}

	/* "No price" is a statement, not a number: a lighter weight than a change. */
	.change.no-price {
		font-weight: 500;
	}

	.price,
	.name {
		font-size: max(11px, calc(var(--detail-font-size) * 0.9));
	}

	.price {
		font-weight: 440;
	}

	.name {
		font-weight: 400;
		letter-spacing: 0.005em;
	}

	/*
	 * The badge sits on a darker step of the tile's own color; both colors come from the color
	 * scale, whose tests check the badge text for 4.5:1 on every fill. It is drawn a little
	 * smaller than the detail lines, so it qualifies the price without shouting, but never under
	 * 11 px: it is the honesty cue. Label fitting sizes the badge at the full detail size
	 * (11 px or more), so the floor never makes it wider than its fitted room.
	 */
	.status-badge {
		margin: 0.2em 0;
		padding: 0.12em 0.55em;
		border: 1px solid transparent;
		border-radius: 999px;
		background: var(--status-badge-backing-color);
		color: var(--status-badge-text-color);
		font-size: max(11px, calc(var(--detail-font-size) * 0.86));
		font-weight: 520;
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
		border-radius: inherit;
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

	/*
	 * The live price flash: a ring in a light step of the move's hue that fades out, so it says
	 * which price just moved without covering (or lowering the contrast of) any text. Brief and
	 * subtle; a color fade only, so it stays under reduced motion.
	 */
	.price-flash {
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: inset 0 0 0 2px var(--price-flash-color);
		opacity: 0;
		pointer-events: none;
		animation: price-flash-fade 700ms var(--ease-out);
	}

	@keyframes price-flash-fade {
		0% {
			opacity: 0.95;
		}
		100% {
			opacity: 0;
		}
	}

	/* A changed number slides in a few pixels in the direction of the move. */
	.arrived-moving-up {
		animation: number-arrives-from-below 180ms var(--ease-out);
	}

	.arrived-moving-down {
		animation: number-arrives-from-above 180ms var(--ease-out);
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

	/* Reduced motion: nothing moves. The flash stays: a color fade, no movement. */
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
