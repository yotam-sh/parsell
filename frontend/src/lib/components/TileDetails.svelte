<!--
@component
Everything known about one tile's price (ADR 0008 tooltip), as a small card: ticker, name,
exchange and sector; the price with currency and the change with what it measures (worded from
the quote's `change_window`); the regular-session move beside an after-hours move; session, how
current the price is (including "No trade since the close"), its age, its source, and whether
the tile's size is estimated. For a known stock without a price: a "No price" pill in the gray
tile's colors and what that means (ADR 0008, amendment of 2026-12-05).
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import { resolveTileColors, type ChangeColorPaletteName } from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteCell } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { classifyPriceStatus, measurePriceAgeSeconds } from '#lib/quotes/classifyPriceStatus.ts';
	import {
		describeChangeBaseline,
		describePriceStatus,
		describeSession,
		formatChangePercent,
		formatMarketCapUsd,
		formatPrice,
		formatPriceAge,
		NO_PRICE_EXPLANATION,
		NO_PRICE_TILE_TEXT
	} from '#lib/quotes/describeQuote.ts';
	import { sectorGroupNameFor } from '#lib/treemap/layoutTreemapTiles.ts';
	import SessionIcon from './SessionIcon.svelte';

	interface Props {
		profile: InstrumentProfile;
		quoteCell: InstrumentQuoteCell;
		clock: PriceClock;
		/** True when the tile's area stands in for an unknown market cap (By sector view). */
		sizeEstimated: boolean;
		/** The board's palette, so the change is written in the same hues as the tiles. */
		paletteName: ChangeColorPaletteName;
	}

	let { profile, quoteCell, clock, sizeEstimated, paletteName }: Props = $props();

	const quote = $derived(quoteCell.quote);
	const priceStatus = $derived(
		quote ? classifyPriceStatus(quote, clock.nowMilliseconds) : undefined
	);
	const pricedAtTime = $derived(
		quote
			? new Date(quote.priced_at).toLocaleTimeString('en-US', {
					hour: '2-digit',
					minute: '2-digit',
					hourCycle: 'h23'
				})
			: ''
	);
</script>

<div class="tile-details">
	<div class="details-heading">
		<p class="details-ticker">{profile.ticker}</p>
		<p class="details-name">{profile.name}</p>
	</div>
	<p class="details-identity">{profile.exchange_name} · {sectorGroupNameFor(profile)}</p>
	{#if quote && priceStatus}
		{@const changeColors = resolveTileColors(quote.change_percent, quote.session, paletteName)}
		<div class="details-quote">
			<span class="details-price numeric">
				{formatPrice(quote.last_price, quote.currency_code)}
			</span>
			<!-- The change in its tile's own colors, so the card and the tile read as one. -->
			<span
				class="details-change numeric"
				style:background-color={changeColors.fillHex}
				style:color={changeColors.textHex}
			>
				{formatChangePercent(quote.change_percent)}
			</span>
			<span class="details-baseline">{describeChangeBaseline(quote)}</span>
		</div>
		<dl>
			{#if quote.change_window === 'since_regular_close'}
				<!-- Both moves (ADR 0008). Without a trade since the close they are the same move. -->
				<dt>Regular session</dt>
				<dd class="numeric">{formatChangePercent(quote.regular_session_change_percent)}</dd>
			{/if}
			<dt>Session</dt>
			<dd class="with-icon">
				<!-- The words name the session; the icon repeats them, so it is not announced twice. -->
				<SessionIcon session={quote.session} decorative />
				{describeSession(quote.session)}
			</dd>
			<dt>Status</dt>
			<dd class="status-{priceStatus.kind}">{describePriceStatus(priceStatus)}</dd>
			<dt>Priced</dt>
			<dd>
				{formatPriceAge(measurePriceAgeSeconds(quote, clock.nowMilliseconds))} at {pricedAtTime}
			</dd>
			<dt>Source</dt>
			<dd>
				{quote.source_provider === 'fixtures' ? 'Sample data (fixtures)' : quote.source_provider}
			</dd>
			<dt>Size</dt>
			<dd>{@render sizeDescription()}</dd>
		</dl>
	{:else if quoteCell.isUnpriced}
		<div class="details-quote">
			<!-- The gray of the tile, so the card and the tile read as one. -->
			<span class="details-no-price">{NO_PRICE_TILE_TEXT}</span>
			<span class="details-baseline">{NO_PRICE_EXPLANATION}</span>
		</div>
		<dl>
			<dt>Size</dt>
			<dd>{@render sizeDescription()}</dd>
		</dl>
	{:else}
		<p class="details-waiting">Waiting for the first price.</p>
	{/if}
</div>

{#snippet sizeDescription()}
	{#if sizeEstimated}
		Estimated: market cap unknown, shown at the board's median size
	{:else if profile.market_cap_usd !== null}
		Market cap {formatMarketCapUsd(profile.market_cap_usd)}
	{:else}
		Equal tiles
	{/if}
{/snippet}

<style>
	.tile-details {
		display: grid;
		gap: 0.2rem;
		min-width: 15rem;
		font-size: 0.8125rem;
		line-height: 1.4;
	}

	p {
		margin: 0;
	}

	.details-heading {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		min-width: 0;
	}

	.details-ticker {
		font-size: 0.9375rem;
		font-weight: 650;
		letter-spacing: -0.01em;
	}

	.details-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-color);
	}

	.details-identity,
	.details-waiting,
	.details-baseline {
		color: var(--text-muted-color);
	}

	.details-quote {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.2rem 0.6rem;
		margin: 0.6rem 0 0.15rem;
	}

	.details-price {
		font-size: 1.625rem;
		font-weight: 650;
		letter-spacing: -0.025em;
		line-height: 1.15;
	}

	/* A pill in the tile's fill and text colors (4.5:1 checked by the color scale's tests). */
	.details-change {
		padding: 0.15rem 0.5rem;
		border-radius: 999px;
		font-size: 0.875rem;
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08);
	}

	.details-baseline {
		flex-basis: 100%;
		font-size: 0.75rem;
	}

	/* The unpriced tile's gray and text tokens (4.5:1 checked by uiColorTokens.test.ts). */
	.details-no-price {
		padding: 0.15rem 0.6rem;
		border-radius: 999px;
		background: var(--unpriced-tile-background-color);
		color: var(--unpriced-tile-text-color);
		font-size: 0.875rem;
		font-weight: 600;
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08);
	}

	/* The explanation is a sentence, not a caption: room for two lines under the pill. */
	.details-no-price + .details-baseline {
		max-width: 17rem;
		font-size: 0.8125rem;
	}

	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.25rem 1rem;
		margin: 0.55rem 0 0;
		padding-top: 0.65rem;
		border-top: 1px solid var(--panel-border-color);
	}

	dt {
		color: var(--text-muted-color);
	}

	dd {
		margin: 0;
	}

	.numeric {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}

	.with-icon {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
	}

	.status-stale {
		font-weight: 600;
		text-decoration: underline dashed;
		text-underline-offset: 0.2em;
	}
</style>
