/**
 * Settings that belong to the person looking, not to the board: today, the color palette.
 * Kept apart from the guest board so they survive a board reset and, later, sign-up.
 */
import type { ChangeColorPaletteName } from '#lib/color/changeColorScale.ts';

export const VIEWER_PREFERENCES_STORAGE_KEY = 'parsell.viewerPreferences.v1';

function isPaletteName(candidate: unknown): candidate is ChangeColorPaletteName {
	return candidate === 'red_green' || candidate === 'blue_orange';
}

export class ViewerPreferences {
	paletteName = $state<ChangeColorPaletteName>('red_green');
	#storage: Pick<Storage, 'getItem' | 'setItem'> | null;

	constructor(storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
		this.#storage = storage;
		try {
			const stored: unknown = JSON.parse(
				storage?.getItem(VIEWER_PREFERENCES_STORAGE_KEY) ?? 'null'
			);
			if (typeof stored === 'object' && stored !== null && 'paletteName' in stored) {
				if (isPaletteName(stored.paletteName)) this.paletteName = stored.paletteName;
			}
		} catch {
			// Unreadable or unavailable storage: keep the defaults.
		}
	}

	/** Choose the tile palette and remember it in this browser. */
	choosePalette(paletteName: ChangeColorPaletteName): void {
		this.paletteName = paletteName;
		try {
			this.#storage?.setItem(VIEWER_PREFERENCES_STORAGE_KEY, JSON.stringify({ paletteName }));
		} catch {
			// The choice still applies for this visit.
		}
	}
}
