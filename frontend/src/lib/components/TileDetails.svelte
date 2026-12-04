<!--
@component
Everything known about one tile's price (ADR 0008 tooltip): name, price with currency, change
and its baseline, the regular-session move during extended hours, session, how current the
price is, its age, its source, and whether the tile's size is estimated.
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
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
		formatPriceAge
	} from '#lib/quotes/describeQuote.ts';
	import { sectorGroupNameFor } from '#lib/treemap/layoutTreemapTiles.ts';
	import SessionIcon from './SessionIcon.svelte';

	interface Props {
		profile: InstrumentProfile;
		quoteCell: InstrumentQuoteCell;
		clock: PriceClock;
		/** True when the tile's area stands in for an unknown market cap (By sector view). */
		sizeEstimated: boolean;
	}

	let { profile, quoteCell, clock, sizeEstimated }: Props = $props();

	const quote = $derived(quoteCell.quote);
	const priceStatus = $derived(
		quote ? classifyPriceStatus(quote, clock.nowMilliseconds) : undefined
	);
	const isExtendedHours = $derived(
		quote?.session === 'pre_market' ||
			quote?.session === 'post_market' ||
			quote?.session === 'overnight'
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
	<p class="details-name">{profile.name}</p>
	<p class="details-identity">
		{profile.ticker} · {profile.exchange_name} · {sectorGroupNameFor(profile)}
	</p>
	{#if quote && priceStatus}
		<dl>
			<dt>Price</dt>
			<dd class="numeric">{formatPrice(quote.last_price, quote.currency_code)}</dd>
			<dt>Change</dt>
			<dd>
				<span class="numeric">{formatChangePercent(quote.change_percent)}</span>
				{describeChangeBaseline(quote.session)}
			</dd>
			{#if isExtendedHours}
				<dt>Regular session</dt>
				<dd class="numeric">{formatChangePercent(quote.regular_session_change_percent)}</dd>
			{/if}
			<dt>Session</dt>
			<dd class="with-icon">
				<SessionIcon session={quote.session} />
				{describeSession(quote.session)}
			</dd>
			<dt>Status</dt>
			<dd class="status-{priceStatus.kind}">{describePriceStatus(priceStatus)}</dd>
			<dt>Priced</dt>
			<dd>
				{formatPriceAge(measurePriceAgeSeconds(quote, clock.nowMilliseconds))} at {pricedAtTime}
			</dd>
			<dt>Source</dt>
			<dd>{quote.source_provider}</dd>
			<dt>Size</dt>
			<dd>
				{#if sizeEstimated}
					Estimated: market cap unknown, shown at the board's median size
				{:else if profile.market_cap_usd !== null}
					Market cap {formatMarketCapUsd(profile.market_cap_usd)}
				{:else}
					Equal tiles
				{/if}
			</dd>
		</dl>
	{:else}
		<p class="details-waiting">Waiting for the first price.</p>
	{/if}
</div>

<style>
	.tile-details {
		display: grid;
		gap: 0.35rem;
		font-size: 0.8125rem;
		line-height: 1.35;
	}

	p {
		margin: 0;
	}

	.details-name {
		font-weight: 650;
		font-size: 0.9375rem;
	}

	.details-identity,
	.details-waiting {
		color: var(--text-muted-color);
	}

	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.2rem 0.75rem;
		margin: 0.25rem 0 0;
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
