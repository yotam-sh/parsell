/**
 * Which modifier key carries the page's command shortcuts. Apple platforms use Command: there
 * Control+K is a system-wide text-editing command (delete to the end of the line), so the page
 * must leave it alone. Elsewhere Control+K is the usual command-palette shortcut.
 */

/** The parts of `navigator` that name the platform; a parameter so tests can pass any platform. */
export interface PlatformNavigator {
	readonly platform?: string;
	/** User-Agent Client Hints: Chromium browsers only, hence the `platform` fallback. */
	readonly userAgentData?: { readonly platform?: string };
}

/** macOS ("macOS", "MacIntel"), iOS ("iOS", "iPhone", "iPod") and iPadOS ("iPad", "MacIntel"). */
const APPLE_PLATFORM_PATTERN = /^(mac|iphone|ipad|ipod|ios)/i;

/**
 * Whether the browser runs on an Apple platform, from `navigator.userAgentData.platform` when
 * the browser offers it, else `navigator.platform`. False without a navigator.
 *
 * @param platformNavigator - Usually `navigator`; undefined where there is none.
 */
export function detectApplePlatform(platformNavigator: PlatformNavigator | undefined): boolean {
	const platformName =
		platformNavigator?.userAgentData?.platform || platformNavigator?.platform || '';
	return APPLE_PLATFORM_PATTERN.test(platformName);
}

/** The modifier and key fields of a keyboard event; plain objects in tests. */
export type ShortcutKeys = Pick<
	KeyboardEvent,
	'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>;

/**
 * Whether a key press is the add-stock palette shortcut: Command+K on Apple platforms (Control+K
 * stays a text-editing command there), Control+K or Meta+K elsewhere. Shift and Alt variants
 * are left to the browser.
 *
 * @param keys - The key press.
 * @param onApplePlatform - From {@link detectApplePlatform}.
 */
export function isPaletteShortcut(keys: ShortcutKeys, onApplePlatform: boolean): boolean {
	if (keys.altKey || keys.shiftKey || keys.key.toLowerCase() !== 'k') return false;
	return onApplePlatform ? keys.metaKey && !keys.ctrlKey : keys.ctrlKey || keys.metaKey;
}

/**
 * The palette shortcut for `aria-keyshortcuts`, in that attribute's key names.
 *
 * @param onApplePlatform - From {@link detectApplePlatform}.
 */
export function describePaletteShortcut(onApplePlatform: boolean): string {
	return onApplePlatform ? 'Meta+K' : 'Control+K Meta+K';
}
