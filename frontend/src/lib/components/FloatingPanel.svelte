<!--
@component
A panel fixed near a screen point or a tile, kept inside the viewport. Used by the tile tooltip
(follows the pointer) and the tile menu (opens where the tile was clicked). Placement is
measured after render, so the panel never covers the point it belongs to and never overflows.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ScreenPoint } from './tileInteractions';

	interface Props {
		/** Where to place the panel: below and right of this point, flipped near the edges. */
		anchor: ScreenPoint;
		children: Snippet;
		/** Extra attributes for the panel element (role, id, aria attributes). */
		[attribute: string]: unknown;
	}

	let { anchor, children, ...attributes }: Props = $props();

	const POINTER_OFFSET_PX = 14;
	const VIEWPORT_MARGIN_PX = 8;

	let panelElement: HTMLDivElement | undefined = $state();
	let placement = $state({ left: -9999, top: -9999 });

	$effect(() => {
		if (!panelElement) return;
		const { offsetWidth: panelWidth, offsetHeight: panelHeight } = panelElement;
		const viewportWidth = document.documentElement.clientWidth;
		const viewportHeight = document.documentElement.clientHeight;
		let left = anchor.x + POINTER_OFFSET_PX;
		let top = anchor.y + POINTER_OFFSET_PX;
		if (left + panelWidth > viewportWidth - VIEWPORT_MARGIN_PX)
			left = anchor.x - POINTER_OFFSET_PX - panelWidth;
		if (top + panelHeight > viewportHeight - VIEWPORT_MARGIN_PX)
			top = anchor.y - POINTER_OFFSET_PX - panelHeight;
		placement = {
			left: Math.max(
				VIEWPORT_MARGIN_PX,
				Math.min(left, viewportWidth - panelWidth - VIEWPORT_MARGIN_PX)
			),
			top: Math.max(
				VIEWPORT_MARGIN_PX,
				Math.min(top, viewportHeight - panelHeight - VIEWPORT_MARGIN_PX)
			)
		};
	});
</script>

<div
	bind:this={panelElement}
	class="floating-panel"
	style:transform="translate({placement.left}px, {placement.top}px)"
	{...attributes}
>
	{@render children()}
</div>

<style>
	.floating-panel {
		position: fixed;
		left: 0;
		top: 0;
		z-index: 20;
		max-width: min(22rem, calc(100vw - 16px));
		padding: 0.8rem 0.95rem 0.85rem;
		/* A lighter edge than other panels: it sits over bright tiles, not over the page. */
		border: 1px solid #3b3f46;
		border-radius: 12px;
		background: var(--raised-background-color);
		color: var(--text-color);
		box-shadow: var(--shadow-raised);
		/* Appears quickly where it is needed; it follows the pointer without animating. */
		animation: panel-appears var(--duration-quick) var(--ease-out);
	}

	@keyframes panel-appears {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.floating-panel {
			animation: none;
		}
	}
</style>
