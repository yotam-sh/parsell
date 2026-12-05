<!--
@component
A panel fixed near a tile or a screen point, kept inside the viewport. Used by the tile
tooltip (beside its tile, level with the pointer) and the tile menu (opens where the tile was
clicked). Placement (`placeFloatingPanel`) is measured after render, so the panel never covers
the tile it describes when there is room beside it, never covers the pointer, and never
overflows.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { placeFloatingPanel, type ScreenRectangle } from './placeFloatingPanel';
	import type { ScreenPoint } from './tileInteractions';

	interface Props {
		/** The pointer (or the point clicked); `null` when the tile was reached by keyboard. */
		anchor: ScreenPoint | null;
		/** The tile the panel belongs to: the panel goes beside it when there is room. */
		anchorRectangle?: ScreenRectangle | null;
		children: Snippet;
		/** Extra attributes for the panel element (role, id, aria attributes). */
		[attribute: string]: unknown;
	}

	let { anchor, anchorRectangle = null, children, ...attributes }: Props = $props();

	let panelElement: HTMLDivElement | undefined = $state();
	let placement = $state({ left: -9999, top: -9999, side: 'pointer' });

	$effect(() => {
		if (!panelElement) return;
		placement = placeFloatingPanel({
			anchorRectangle,
			pointer: anchor,
			panelWidth: panelElement.offsetWidth,
			panelHeight: panelElement.offsetHeight,
			viewportWidth: document.documentElement.clientWidth,
			viewportHeight: document.documentElement.clientHeight
		});
	});
</script>

<div
	bind:this={panelElement}
	class="floating-panel"
	data-side={placement.side}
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
		border: 1px solid #464a51;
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
