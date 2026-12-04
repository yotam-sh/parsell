/**
 * The tile color scale (ADR 0008): a diverging scale centred on 0%, losses one hue and gains
 * another, near zero a dark neutral, full strength at ±3%, interpolated in OKLCH. Tiles
 * outside the regular session get a dimmed fill; text keeps at least 4.5:1 contrast on every
 * fill, flipping between light and dark text where needed.
 *
 * Values set by visual pass 1 (ADR 0008 amendment of 2026-12-04): a calm rose and a calm green
 * of equal lightness, a cool dark neutral. Every value is checked by the contrast unit tests, so
 * tuning cannot silently break legibility.
 */
import type { TradingSession } from '#lib/api/types.ts';
import {
	formatOklchAsHex,
	mapOklchIntoSrgbGamut,
	measureContrastRatio,
	type OklchColor
} from './oklchColor';

/** The absolute change at which a tile reaches its full color (finviz's convention). */
export const FULL_STRENGTH_CHANGE_PERCENT = 3;

/** WCAG AA for normal text: every tile label must reach this against its fill. */
export const MINIMUM_TEXT_CONTRAST_RATIO = 4.5;

/** Viewer setting: the default red and green, or a color-blind-safe blue and orange. */
export type ChangeColorPaletteName = 'red_green' | 'blue_orange';

interface ChangeColorPalette {
	/** Shown to people choosing a palette. */
	label: string;
	lossColor: OklchColor;
	gainColor: OklchColor;
}

/** The board card's surface (`--card-background-color`); dimmed fills move toward it. */
export const BOARD_BACKGROUND_COLOR: OklchColor = {
	lightness: 0.205,
	chroma: 0.008,
	hueDegrees: 260
};

/** The raised surface of popovers and the details card (`--raised-background-color`). */
export const RAISED_SURFACE_COLOR: OklchColor = {
	lightness: 0.245,
	chroma: 0.009,
	hueDegrees: 260
};

/**
 * The neutral midpoint. Achromatic, so the scale is continuous through 0% whichever side's
 * hue it blends toward.
 */
const NEUTRAL_CHANGE_COLOR: OklchColor = { lightness: 0.33, chroma: 0, hueDegrees: 0 };

export const CHANGE_COLOR_PALETTES: Record<ChangeColorPaletteName, ChangeColorPalette> = {
	red_green: {
		label: 'Red and green',
		// Calm rather than alarm red: a rose loss and an emerald gain (R01's quality). Hues sit
		// away from orange and yellow, so small moves tint mauve and teal-green, not brown and olive.
		lossColor: { lightness: 0.54, chroma: 0.16, hueDegrees: 10 },
		gainColor: { lightness: 0.53, chroma: 0.13, hueDegrees: 160 }
	},
	// Red-green is the most common color-vision deficiency; blue and orange stay distinct for
	// protanopia and deuteranopia alike.
	blue_orange: {
		label: 'Blue and orange (color-blind safe)',
		lossColor: { lightness: 0.55, chroma: 0.13, hueDegrees: 55 },
		gainColor: { lightness: 0.53, chroma: 0.14, hueDegrees: 252 }
	}
};

/**
 * How far an off-hours fill moves toward the board background (lightness) and how much
 * chroma it keeps. Strong enough to read as "main hours are off" at a glance, weak enough
 * that the direction of the move stays visible.
 */
const OFF_HOURS_LIGHTNESS_TOWARD_BACKGROUND = 0.32;
const OFF_HOURS_CHROMA_KEPT = 0.7;

/**
 * Below 1, small moves get proportionally more color than large ones (strength =
 * (|change| / 3%) ^ exponent). Most daily moves are within ±1%; on a linear scale they all read
 * as the same gray. Still monotonic: a bigger move is always a stronger color.
 */
const SMALL_MOVE_EMPHASIS_EXPONENT = 0.7;

export const LIGHT_TEXT_COLOR: OklchColor = { lightness: 0.985, chroma: 0, hueDegrees: 0 };
export const DARK_TEXT_COLOR: OklchColor = { lightness: 0.17, chroma: 0.01, hueDegrees: 260 };

/**
 * The fill for a change percentage, before any session dimming.
 *
 * Lightness and chroma move from the neutral midpoint to the side's full color by the eased
 * strength (see {@link SMALL_MOVE_EMPHASIS_EXPONENT}); beyond ±3% the color stays at full strength.
 */
export function colorForChangePercent(
	changePercent: number,
	paletteName: ChangeColorPaletteName
): OklchColor {
	const palette = CHANGE_COLOR_PALETTES[paletteName];
	const sideColor = changePercent < 0 ? palette.lossColor : palette.gainColor;
	const strength =
		Math.min(1, Math.abs(changePercent) / FULL_STRENGTH_CHANGE_PERCENT) **
		SMALL_MOVE_EMPHASIS_EXPONENT;
	return mapOklchIntoSrgbGamut({
		lightness:
			NEUTRAL_CHANGE_COLOR.lightness +
			(sideColor.lightness - NEUTRAL_CHANGE_COLOR.lightness) * strength,
		chroma:
			NEUTRAL_CHANGE_COLOR.chroma + (sideColor.chroma - NEUTRAL_CHANGE_COLOR.chroma) * strength,
		hueDegrees: sideColor.hueDegrees
	});
}

/** Whether a session's tiles get the dimmed fill: every session except the regular one. */
export function isOffHoursSession(session: TradingSession): boolean {
	return session !== 'regular';
}

/** Dim a fill toward the board background for tiles outside the regular session. */
export function dimFillForOffHours(fill: OklchColor): OklchColor {
	return {
		lightness:
			fill.lightness +
			(BOARD_BACKGROUND_COLOR.lightness - fill.lightness) * OFF_HOURS_LIGHTNESS_TOWARD_BACKGROUND,
		chroma: fill.chroma * OFF_HOURS_CHROMA_KEPT,
		hueDegrees: fill.hueDegrees
	};
}

/** The light or dark text color, whichever contrasts more with `fill`. */
export function pickReadableTextColor(fill: OklchColor): OklchColor {
	return measureContrastRatio(fill, LIGHT_TEXT_COLOR) >= measureContrastRatio(fill, DARK_TEXT_COLOR)
		? LIGHT_TEXT_COLOR
		: DARK_TEXT_COLOR;
}

/**
 * How much of the fill's lightness and chroma the status badge's backing keeps: a darker step
 * of the tile's own color, so the badge reads as part of the tile.
 */
const STATUS_BADGE_BACKING_FRACTION = 0.65;

/**
 * The colors one tile paints, as CSS hex strings, plus measured contrasts.
 *
 * Every text line on the fill (ticker, change, price, name) and the status cue use `textHex`
 * at full opacity; the status badge has its own backing and text color.
 */
export interface TileColors {
	fillHex: string;
	textHex: string;
	textContrastRatio: number;
	/** Whether the text is the light or the dark text color (shading may only darken light). */
	textTone: 'light' | 'dark';
	statusBadgeBackingHex: string;
	statusBadgeTextHex: string;
	statusBadgeTextContrastRatio: number;
}

/** Fill, text and status badge colors for a fill, with their contrasts measured. */
function buildTileColors(fill: OklchColor): TileColors {
	const text = pickReadableTextColor(fill);
	const statusBadgeBacking: OklchColor = {
		lightness: fill.lightness * STATUS_BADGE_BACKING_FRACTION,
		chroma: fill.chroma * STATUS_BADGE_BACKING_FRACTION,
		hueDegrees: fill.hueDegrees
	};
	const statusBadgeText = pickReadableTextColor(statusBadgeBacking);
	return {
		fillHex: formatOklchAsHex(fill),
		textHex: formatOklchAsHex(text),
		textContrastRatio: measureContrastRatio(fill, text),
		textTone: text === LIGHT_TEXT_COLOR ? 'light' : 'dark',
		statusBadgeBackingHex: formatOklchAsHex(statusBadgeBacking),
		statusBadgeTextHex: formatOklchAsHex(statusBadgeText),
		statusBadgeTextContrastRatio: measureContrastRatio(statusBadgeBacking, statusBadgeText)
	};
}

const tileColorsCache = new Map<string, TileColors>();

/**
 * Fill and text colors for a tile with the given change and session.
 *
 * Results are cached per 0.01% step (the precision a tile displays), so a price tick costs
 * a map lookup rather than color maths and contrast checks.
 */
export function resolveTileColors(
	changePercent: number,
	session: TradingSession,
	paletteName: ChangeColorPaletteName
): TileColors {
	const roundedChangePercent = Math.round(changePercent * 100) / 100;
	const dimmed = isOffHoursSession(session);
	const cacheKey = `${paletteName}|${dimmed ? 'dim' : 'full'}|${roundedChangePercent}`;
	const cached = tileColorsCache.get(cacheKey);
	if (cached) return cached;
	const undimmedFill = colorForChangePercent(roundedChangePercent, paletteName);
	const fill = dimmed ? dimFillForOffHours(undimmedFill) : undimmedFill;
	const tileColors = buildTileColors(fill);
	tileColorsCache.set(cacheKey, tileColors);
	return tileColors;
}

/** Fill for a tile whose first price has not arrived yet: the off-hours neutral. */
export const AWAITING_PRICE_TILE_COLORS: TileColors = buildTileColors(
	dimFillForOffHours(NEUTRAL_CHANGE_COLOR)
);

/**
 * CSS `linear-gradient` stops for the legend, from the full loss color through neutral to the
 * full gain color, sampled from the same scale the tiles use.
 */
export function buildLegendGradientStops(paletteName: ChangeColorPaletteName): string {
	const sampleCount = 13;
	return Array.from({ length: sampleCount }, (_, index) => {
		const changePercent =
			-FULL_STRENGTH_CHANGE_PERCENT +
			(index * 2 * FULL_STRENGTH_CHANGE_PERCENT) / (sampleCount - 1);
		const position = (index / (sampleCount - 1)) * 100;
		return `${formatOklchAsHex(colorForChangePercent(changePercent, paletteName))} ${position.toFixed(1)}%`;
	}).join(', ');
}

const priceFlashHexCache = new Map<string, string>();

/**
 * The color of the brief flash that marks a price move: a light step of the side's hue, drawn as
 * a ring on the tile's edge (never over its text, so text contrast never drops).
 */
export function resolvePriceFlashHex(
	direction: 'up' | 'down',
	paletteName: ChangeColorPaletteName
): string {
	const cacheKey = `${paletteName}|${direction}`;
	let flashHex = priceFlashHexCache.get(cacheKey);
	if (!flashHex) {
		const palette = CHANGE_COLOR_PALETTES[paletteName];
		const sideColor = direction === 'up' ? palette.gainColor : palette.lossColor;
		flashHex = formatOklchAsHex(
			mapOklchIntoSrgbGamut({
				lightness: 0.87,
				chroma: sideColor.chroma,
				hueDegrees: sideColor.hueDegrees
			})
		);
		priceFlashHexCache.set(cacheKey, flashHex);
	}
	return flashHex;
}

/** Lightness of change text on the dark surfaces: light enough for 4.5:1 on the raised one. */
const CHANGE_TEXT_LIGHTNESS = 0.8;
const CHANGE_TEXT_CHROMA_LIMIT = 0.12;

/**
 * Text color for a signed change written on a surface (sector headers, the details card): a
 * light step of the side's hue, or the muted text color at exactly zero. The sign is always
 * written too, so the color is never the only cue. Tests check 4.5:1 on the card and raised
 * surfaces.
 */
export function resolveChangeTextHex(
	changePercent: number,
	paletteName: ChangeColorPaletteName
): string {
	if (changePercent === 0) return NEUTRAL_CHANGE_TEXT_HEX;
	const cacheKey = `${paletteName}|${changePercent > 0 ? 'gain' : 'loss'}`;
	let textHex = changeTextHexCache.get(cacheKey);
	if (!textHex) {
		const palette = CHANGE_COLOR_PALETTES[paletteName];
		const sideColor = changePercent > 0 ? palette.gainColor : palette.lossColor;
		textHex = formatOklchAsHex(
			mapOklchIntoSrgbGamut({
				lightness: CHANGE_TEXT_LIGHTNESS,
				chroma: Math.min(sideColor.chroma, CHANGE_TEXT_CHROMA_LIMIT),
				hueDegrees: sideColor.hueDegrees
			})
		);
		changeTextHexCache.set(cacheKey, textHex);
	}
	return textHex;
}

const changeTextHexCache = new Map<string, string>();

/** `--text-muted-color` in app.css: an unchanged value reads as neutral text. */
export const NEUTRAL_CHANGE_TEXT_HEX = '#a0a5ac';
