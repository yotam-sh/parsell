<!--
@component
The small tile menu: the tile's details plus "Remove from board". Opens on click, Enter, Space
or the context-menu key, so it also gives touch users the details a tooltip gives mouse users.
Focus moves to the first action; Escape closes and returns focus to the tile; clicking or
tabbing outside closes it.
-->
<script lang="ts">
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import type { ChangeColorPaletteName } from '#lib/color/changeColorScale.ts';
	import type { InstrumentQuoteCell } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import FloatingPanel from './FloatingPanel.svelte';
	import TileDetails from './TileDetails.svelte';
	import type { ScreenPoint } from './tileInteractions';

	interface Props {
		profile: InstrumentProfile;
		quoteCell: InstrumentQuoteCell;
		clock: PriceClock;
		sizeEstimated: boolean;
		paletteName: ChangeColorPaletteName;
		anchor: ScreenPoint;
		onRemove: () => void;
		onClose: (options: { returnFocusToTile: boolean }) => void;
	}

	let { profile, quoteCell, clock, sizeEstimated, paletteName, anchor, onRemove, onClose }: Props =
		$props();

	let menuElement: HTMLDivElement | undefined = $state();
	let removeButton: HTMLButtonElement | undefined = $state();

	$effect(() => {
		removeButton?.focus();
	});

	$effect(() => {
		// Close on a press anywhere outside the menu. Registered after the opening click has
		// finished, so that click does not immediately close the menu again.
		const closeOnOutsidePress = (event: PointerEvent) => {
			if (menuElement && !menuElement.contains(event.target as Node)) {
				onClose({ returnFocusToTile: false });
			}
		};
		const registration = setTimeout(() =>
			window.addEventListener('pointerdown', closeOnOutsidePress)
		);
		return () => {
			clearTimeout(registration);
			window.removeEventListener('pointerdown', closeOnOutsidePress);
		};
	});
</script>

<FloatingPanel {anchor} role="dialog" aria-label="{profile.ticker} details and actions">
	<div
		bind:this={menuElement}
		class="tile-menu"
		role="presentation"
		onkeydown={(event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				onClose({ returnFocusToTile: true });
			}
		}}
		onfocusout={(event) => {
			const nextFocus = event.relatedTarget as Node | null;
			if (nextFocus && menuElement && !menuElement.contains(nextFocus)) {
				onClose({ returnFocusToTile: false });
			}
		}}
	>
		<TileDetails {profile} {quoteCell} {clock} {sizeEstimated} {paletteName} />
		<div class="tile-menu-actions">
			<button bind:this={removeButton} type="button" class="remove-button" onclick={onRemove}>
				Remove {profile.ticker} from board
			</button>
			<button
				type="button"
				class="close-button"
				onclick={() => onClose({ returnFocusToTile: true })}
			>
				Close
			</button>
		</div>
	</div>
</FloatingPanel>

<style>
	.tile-menu {
		display: grid;
		gap: 0.75rem;
	}

	.tile-menu-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	button {
		min-height: 2rem;
		padding: 0.3rem 0.75rem;
		border: 1px solid var(--control-border-color);
		border-radius: var(--radius-small);
		background: var(--control-background-color);
		color: var(--text-color);
		font: inherit;
		font-size: 0.8125rem;
		cursor: pointer;
	}

	button:hover {
		background: var(--control-hover-background-color);
	}

	button:focus-visible {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: 2px;
	}
</style>
