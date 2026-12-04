import { describe, expect, it } from 'vitest';
import type { TradingSession } from '#lib/api/types.ts';
import {
	AWAITING_PRICE_TILE_COLORS,
	CHANGE_COLOR_PALETTES,
	colorForChangePercent,
	DARK_TEXT_COLOR,
	dimFillForOffHours,
	isOffHoursSession,
	LIGHT_TEXT_COLOR,
	MINIMUM_TEXT_CONTRAST_RATIO,
	BOARD_BACKGROUND_COLOR,
	NEUTRAL_CHANGE_TEXT_HEX,
	pickReadableTextColor,
	RAISED_SURFACE_COLOR,
	resolveChangeTextHex,
	resolvePriceFlashHex,
	resolveTileColors,
	type ChangeColorPaletteName
} from './changeColorScale';
import { measureHexContrastRatio } from '#lib/testing/measureHexContrast.ts';
import { formatOklchAsHex, mapOklchIntoSrgbGamut, measureContrastRatio } from './oklchColor';

const PALETTE_NAMES = Object.keys(CHANGE_COLOR_PALETTES) as ChangeColorPaletteName[];
const SESSIONS: TradingSession[] = ['pre_market', 'regular', 'post_market', 'overnight', 'closed'];

describe('oklchColor', () => {
	it('converts the extremes exactly and measures WCAG contrast', () => {
		const white = { lightness: 1, chroma: 0, hueDegrees: 0 };
		const black = { lightness: 0, chroma: 0, hueDegrees: 0 };
		expect(formatOklchAsHex(white)).toBe('#ffffff');
		expect(formatOklchAsHex(black)).toBe('#000000');
		expect(measureContrastRatio(white, black)).toBeCloseTo(21, 5);
	});

	it('maps out-of-gamut colors by lowering chroma only', () => {
		const vividGreen = { lightness: 0.6, chroma: 0.4, hueDegrees: 145 };
		const mapped = mapOklchIntoSrgbGamut(vividGreen);
		expect(mapped.chroma).toBeLessThan(0.4);
		expect(mapped.chroma).toBeGreaterThan(0.1);
		expect(mapped.lightness).toBe(0.6);
		expect(mapped.hueDegrees).toBe(145);
	});
});

describe('colorForChangePercent', () => {
	it.each(PALETTE_NAMES)('is a gray neutral at 0%% (%s)', (paletteName) => {
		expect(colorForChangePercent(0, paletteName).chroma).toBe(0);
	});

	it.each(PALETTE_NAMES)('uses one hue for losses and another for gains (%s)', (paletteName) => {
		const palette = CHANGE_COLOR_PALETTES[paletteName];
		expect(colorForChangePercent(-1, paletteName).hueDegrees).toBe(palette.lossColor.hueDegrees);
		expect(colorForChangePercent(1, paletteName).hueDegrees).toBe(palette.gainColor.hueDegrees);
	});

	it.each(PALETTE_NAMES)('reaches full strength at ±3%% and stays there (%s)', (paletteName) => {
		expect(colorForChangePercent(3, paletteName)).toEqual(colorForChangePercent(9, paletteName));
		expect(colorForChangePercent(-3, paletteName)).toEqual(colorForChangePercent(-12, paletteName));
		expect(colorForChangePercent(2.9, paletteName)).not.toEqual(
			colorForChangePercent(3, paletteName)
		);
	});

	it.each(PALETTE_NAMES)(
		'grows steadily in lightness and chroma with the size of the move (%s)',
		(paletteName) => {
			for (const sign of [-1, 1]) {
				let previous = colorForChangePercent(0, paletteName);
				for (let step = 1; step <= 30; step += 1) {
					const current = colorForChangePercent((sign * step) / 10, paletteName);
					expect(current.lightness).toBeGreaterThan(previous.lightness);
					expect(current.chroma).toBeGreaterThanOrEqual(previous.chroma);
					previous = current;
				}
			}
		}
	);
});

describe('small moves', () => {
	it.each(PALETTE_NAMES)(
		'tint visibly: a 0.5%% move has at least a quarter of full chroma (%s)',
		(paletteName) => {
			const full = CHANGE_COLOR_PALETTES[paletteName];
			expect(colorForChangePercent(0.5, paletteName).chroma).toBeGreaterThanOrEqual(
				full.gainColor.chroma / 4
			);
			expect(colorForChangePercent(-0.5, paletteName).chroma).toBeGreaterThanOrEqual(
				full.lossColor.chroma / 4
			);
		}
	);
});

describe('session dimming', () => {
	it('dims every session except the regular one', () => {
		expect(SESSIONS.filter(isOffHoursSession)).toEqual([
			'pre_market',
			'post_market',
			'overnight',
			'closed'
		]);
	});

	it('moves the fill toward the background and lowers its chroma', () => {
		const fill = colorForChangePercent(2, 'red_green');
		const dimmed = dimFillForOffHours(fill);
		expect(dimmed.lightness).toBeLessThan(fill.lightness);
		expect(dimmed.chroma).toBeLessThan(fill.chroma);
		expect(dimmed.hueDegrees).toBe(fill.hueDegrees);
	});

	it('dims the fill only: the same change keeps a distinct fill but readable text', () => {
		const regular = resolveTileColors(2, 'regular', 'red_green');
		const afterHours = resolveTileColors(2, 'post_market', 'red_green');
		expect(afterHours.fillHex).not.toBe(regular.fillHex);
		expect(afterHours.textContrastRatio).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
	});
});

describe('text contrast', () => {
	it('reaches 4.5:1 for every text line on every fill, both palettes, every session, -6% to +6%', () => {
		for (const paletteName of PALETTE_NAMES) {
			for (const session of SESSIONS) {
				for (let hundredths = -600; hundredths <= 600; hundredths += 5) {
					const colors = resolveTileColors(hundredths / 100, session, paletteName);
					expect(
						colors.textContrastRatio,
						`${paletteName} ${session} ${hundredths / 100}%`
					).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
				}
			}
		}
		expect(AWAITING_PRICE_TILE_COLORS.textContrastRatio).toBeGreaterThanOrEqual(
			MINIMUM_TEXT_CONTRAST_RATIO
		);
	});

	// Secondary text: the name and price lines and the status cue share the primary text color
	// at full opacity (covered above); the status badge has its own backing and text color.
	it('reaches 4.5:1 on the status badge over every fill, both palettes, every session', () => {
		for (const paletteName of PALETTE_NAMES) {
			for (const session of SESSIONS) {
				for (let hundredths = -600; hundredths <= 600; hundredths += 5) {
					const colors = resolveTileColors(hundredths / 100, session, paletteName);
					expect(
						colors.statusBadgeTextContrastRatio,
						`badge ${paletteName} ${session} ${hundredths / 100}%`
					).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
				}
			}
		}
		expect(AWAITING_PRICE_TILE_COLORS.statusBadgeTextContrastRatio).toBeGreaterThanOrEqual(
			MINIMUM_TEXT_CONTRAST_RATIO
		);
	});

	it('flips to dark text on a light fill', () => {
		expect(pickReadableTextColor({ lightness: 0.92, chroma: 0.05, hueDegrees: 100 })).toBe(
			DARK_TEXT_COLOR
		);
		expect(pickReadableTextColor({ lightness: 0.3, chroma: 0.05, hueDegrees: 100 })).toBe(
			LIGHT_TEXT_COLOR
		);
	});

	it('caches colors per 0.01% step, so a tick costs a lookup', () => {
		expect(resolveTileColors(1.234, 'regular', 'red_green')).toBe(
			resolveTileColors(1.2301, 'regular', 'red_green')
		);
	});
});

describe('change text on surfaces', () => {
	const SURFACES = [BOARD_BACKGROUND_COLOR, RAISED_SURFACE_COLOR].map(formatOklchAsHex);

	it('reaches 4.5:1 on the card and raised surfaces for gains, losses and zero, both palettes', () => {
		for (const paletteName of PALETTE_NAMES) {
			for (const changePercent of [-4, -0.01, 0, 0.01, 4]) {
				for (const surfaceHex of SURFACES) {
					const textHex = resolveChangeTextHex(changePercent, paletteName);
					expect(
						measureHexContrastRatio(textHex, surfaceHex),
						`${paletteName} ${changePercent}% on ${surfaceHex}`
					).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);
				}
			}
		}
	});

	it('uses the side hue by sign and the neutral text color at zero', () => {
		expect(resolveChangeTextHex(0, 'red_green')).toBe(NEUTRAL_CHANGE_TEXT_HEX);
		expect(resolveChangeTextHex(0.5, 'red_green')).not.toBe(
			resolveChangeTextHex(-0.5, 'red_green')
		);
		expect(resolveChangeTextHex(0.5, 'red_green')).toBe(resolveChangeTextHex(3, 'red_green'));
	});

	it('flashes a price move in a light step of the side hue, distinct up and down', () => {
		for (const paletteName of PALETTE_NAMES) {
			const up = resolvePriceFlashHex('up', paletteName);
			const down = resolvePriceFlashHex('down', paletteName);
			expect(up).not.toBe(down);
			// Visible as a ring against the strongest fill of its own side (non-text 3:1).
			expect(
				measureHexContrastRatio(up, resolveTileColors(3, 'regular', paletteName).fillHex)
			).toBeGreaterThanOrEqual(3);
			expect(
				measureHexContrastRatio(down, resolveTileColors(-3, 'regular', paletteName).fillHex)
			).toBeGreaterThanOrEqual(3);
		}
	});
});
