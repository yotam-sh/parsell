import { describe, expect, it } from 'vitest';
import {
	describePaletteShortcut,
	detectApplePlatform,
	isPaletteShortcut,
	type ShortcutKeys
} from './keyboardPlatform.ts';

/** A plain K press with the given modifiers. */
function pressK(modifiers: Partial<ShortcutKeys> = {}): ShortcutKeys {
	return { key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers };
}

describe('detectApplePlatform', () => {
	it('prefers User-Agent Client Hints and falls back to navigator.platform', () => {
		expect(detectApplePlatform({ userAgentData: { platform: 'macOS' }, platform: 'Win32' })).toBe(
			true
		);
		expect(
			detectApplePlatform({ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' })
		).toBe(false);
		// An empty hint (some browsers) falls back too.
		expect(detectApplePlatform({ userAgentData: { platform: '' }, platform: 'MacIntel' })).toBe(
			true
		);
	});

	it('knows macOS, iOS and iPadOS, and nothing else, as Apple', () => {
		for (const platform of ['MacIntel', 'iPhone', 'iPad', 'iPod', 'iOS', 'macOS']) {
			expect(detectApplePlatform({ platform }), platform).toBe(true);
		}
		for (const platform of ['Win32', 'Linux x86_64', 'Android', 'Chrome OS', '']) {
			expect(detectApplePlatform({ platform }), platform).toBe(false);
		}
		expect(detectApplePlatform(undefined)).toBe(false);
	});
});

describe('isPaletteShortcut', () => {
	it('on Apple platforms takes Command+K only, leaving Control+K to text editing', () => {
		expect(isPaletteShortcut(pressK({ metaKey: true }), true)).toBe(true);
		expect(isPaletteShortcut(pressK({ key: 'K', metaKey: true }), true)).toBe(true);
		expect(isPaletteShortcut(pressK({ ctrlKey: true }), true)).toBe(false);
		expect(isPaletteShortcut(pressK({ ctrlKey: true, metaKey: true }), true)).toBe(false);
		expect(describePaletteShortcut(true)).toBe('Meta+K');
	});

	it('elsewhere takes Control+K (and Meta+K)', () => {
		expect(isPaletteShortcut(pressK({ ctrlKey: true }), false)).toBe(true);
		expect(isPaletteShortcut(pressK({ metaKey: true }), false)).toBe(true);
		expect(isPaletteShortcut(pressK(), false)).toBe(false);
		expect(describePaletteShortcut(false)).toBe('Control+K Meta+K');
	});

	it('leaves Shift and Alt variants and other keys to the browser on both platforms', () => {
		for (const onApplePlatform of [true, false]) {
			const modifier = onApplePlatform ? { metaKey: true } : { ctrlKey: true };
			expect(isPaletteShortcut(pressK({ ...modifier, shiftKey: true }), onApplePlatform)).toBe(
				false
			);
			expect(isPaletteShortcut(pressK({ ...modifier, altKey: true }), onApplePlatform)).toBe(false);
			expect(isPaletteShortcut(pressK({ ...modifier, key: 'j' }), onApplePlatform)).toBe(false);
		}
	});
});
