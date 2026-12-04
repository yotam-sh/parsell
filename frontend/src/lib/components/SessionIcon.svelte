<!--
@component
The small icon that names an extended-hours session (ADR 0008): sunrise for pre-market, sunset
for after hours, moon for overnight. Regular and closed sessions have no icon. The icon is an
image with an accessible name such as "After-hours price", drawn in the text color so it keeps
the tile's text contrast.
-->
<script lang="ts">
	import type { TradingSession } from '#lib/api/types.ts';
	import { describeSessionIcon } from '#lib/quotes/describeQuote.ts';

	let { session, decorative = false }: { session: TradingSession; decorative?: boolean } = $props();

	const accessibleName = $derived(describeSessionIcon(session));
</script>

{#if accessibleName}
	<svg
		class="session-icon"
		viewBox="0 0 16 16"
		role={decorative ? undefined : 'img'}
		aria-label={decorative ? undefined : accessibleName}
		aria-hidden={decorative ? 'true' : undefined}
		fill="none"
		stroke="currentColor"
		stroke-width="1.5"
		stroke-linecap="round"
		stroke-linejoin="round"
	>
		{#if !decorative}<title>{accessibleName}</title>{/if}
		{#if session === 'overnight'}
			<path d="M11.5 10.5A5 5 0 0 1 5.5 4.5a5 5 0 1 0 6 6Z" />
		{:else}
			<!-- Half sun on the horizon, with an arrow showing whether it rises or sets. -->
			<path d="M2 12.5h12" />
			<path d="M4.5 12.5a3.5 3.5 0 0 1 7 0" />
			{#if session === 'pre_market'}
				<path d="M8 2.5v4M6.5 4 8 2.5 9.5 4" />
			{:else}
				<path d="M8 2.5v4M6.5 5 8 6.5 9.5 5" />
			{/if}
		{/if}
	</svg>
{/if}

<style>
	.session-icon {
		width: 0.8em;
		height: 0.8em;
		flex: none;
	}
</style>
