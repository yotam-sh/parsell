import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MINIMUM_TEXT_CONTRAST_RATIO } from '#lib/color/changeColorScale.ts';
import { measureHexContrastRatio } from '#lib/testing/measureHexContrast.ts';

/** The hex tokens declared in app.css, read from the file so the test cannot drift from it. */
function readHexTokens(): Map<string, string> {
	// Vitest runs from the frontend directory (and turns CSS imports into empty modules).
	const appCss = readFileSync(join(process.cwd(), 'src', 'app.css'), 'utf8');
	const tokens = new Map<string, string>();
	for (const [, name, hex] of appCss.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})\b/gi)) {
		if (name && hex) tokens.set(name, hex.toLowerCase());
	}
	return tokens;
}

const SURFACES = [
	'page-background-color',
	'board-background-color',
	'card-background-color',
	'raised-background-color',
	'control-hover-background-color',
	'control-selected-background-color'
];
const TEXT_ON_EVERY_SURFACE = ['text-color', 'text-muted-color', 'text-subtle-color', 'link-color'];
/**
 * Session marks (the chips' dots, rings and icons) are graphics, so WCAG 1.4.11 asks 3:1. They
 * sit on the card surface (closed chip) or on an 8% tint of their own color over the page (open
 * and extended chips), which stays darker than the card; checking every solid surface, the
 * raised ones included, covers both.
 */
const SESSION_MARKS = ['session-open-color', 'session-extended-color', 'session-closed-color'];
const MINIMUM_NON_TEXT_CONTRAST_RATIO = 3;

describe('UI color tokens (app.css)', () => {
	const tokens = readHexTokens();
	const hexOf = (name: string) => {
		const hex = tokens.get(name);
		if (!hex) throw new Error(`app.css declares no hex token --${name}`);
		return hex;
	};

	it('keep every text color at 4.5:1 or more on every surface', () => {
		for (const text of TEXT_ON_EVERY_SURFACE) {
			for (const surface of SURFACES) {
				expect(
					measureHexContrastRatio(hexOf(text), hexOf(surface)),
					`--${text} on --${surface}`
				).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
			}
		}
	});

	it('keep every session mark at 3:1 or more on every surface', () => {
		for (const mark of SESSION_MARKS) {
			for (const surface of SURFACES) {
				expect(
					measureHexContrastRatio(hexOf(mark), hexOf(surface)),
					`--${mark} on --${surface}`
				).toBeGreaterThanOrEqual(MINIMUM_NON_TEXT_CONTRAST_RATIO);
			}
		}
	});

	it('keep the sample-data notice and the accent button readable', () => {
		expect(
			measureHexContrastRatio(
				hexOf('sample-notice-text-color'),
				hexOf('sample-notice-background-color')
			)
		).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
		expect(
			measureHexContrastRatio(hexOf('accent-text-color'), hexOf('accent-background-color'))
		).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
	});
});
