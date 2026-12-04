/**
 * The tile color scale (ADR 0008): a diverging scale centred on 0%, losses one hue and gains
 * another, near zero a dark neutral, full strength at ±3%, interpolated in OKLCH. Tiles
 * outside the regular session get a dimmed fill; text keeps at least 4.5:1 contrast on every
 * fill, flipping between light and dark text where needed.
 *
 * Exact values are a neutral first pass; the visual pass (ADR 0010, milestone M4) tunes them.
 * Every value is checked by the contrast unit tests, so tuning cannot silently break legibility.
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

/** Page and board background; dimmed fills move toward it. */
export const BOARD_BACKGROUND_COLOR: OklchColor = {
	lightness: 0.17,
	chroma: 0.008,
	hueDegrees: 260
};

/**
 * The neutral midpoint. Achromatic, so the scale is continuous through 0% whichever side's
 * hue it blends toward.
 */
const NEUTRAL_CHANGE_COLOR: OklchColor = { lightness: 0.34, chroma: 0, hueDegrees: 0 };

export const CHANGE_COLOR_PALETTES: Record<ChangeColorPaletteName, ChangeColorPalette> = {
	red_green: {
		label: 'Red and green',
		lossColor: { lightness: 0.53, chroma: 0.19, hueDegrees: 25 },
		gainColor: { lightness: 0.53, chroma: 0.15, hueDegrees: 150 }
	},
	// Red-green is the most common color-vision deficiency; blue and orange stay distinct for
	// protanopia and deuteranopia alike.
	blue_orange: {
		label: 'Blue and orange (color-blind safe)',
		lossColor: { lightness: 0.55, chroma: 0.14, hueDegrees: 55 },
		gainColor: { lightness: 0.52, chroma: 0.16, hueDegrees: 255 }
	}
};

/**
 * How far an off-hours fill moves toward the board background (lightness) and how much
 * chroma it keeps. Strong enough to read as "main hours are off" at a glance, weak enough
 * that the direction of the move stays visible.
 */
const OFF_HOURS_LIGHTNESS_TOWARD_BACKGROUND = 0.4;
const OFF_HOURS_CHROMA_KEPT = 0.45;

export const LIGHT_TEXT_COLOR: OklchColor = { lightness: 0.985, chroma: 0, hueDegrees: 0 };
export const DARK_TEXT_COLOR: OklchColor = { lightness: 0.17, chroma: 0.01, hueDegrees: 260 };

/**
 * The fill for a change percentage, before any session dimming.
 *
 * Lightness and chroma move linearly from the neutral midpoint to the side's full color, so
 * equal steps in change are equal perceptual steps; beyond ±3% the color stays at full strength.
 */
export function colorForChangePercent(
	changePercent: number,
	paletteName: ChangeColorPaletteName
): OklchColor {
	const palette = CHANGE_COLOR_PALETTES[paletteName];
	const sideColor = changePercent < 0 ? palette.lossColor : palette.gainColor;
	const strength = Math.min(1, Math.abs(changePercent) / FULL_STRENGTH_CHANGE_PERCENT);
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

const priceMoveRingHexCache = new Map<string, string>();

/** Ring colors for the brief tint that marks a price move: lighter steps of each side's hue. */
export function resolvePriceMoveRingHex(
	direction: 'up' | 'down',
	paletteName: ChangeColorPaletteName
): string {
	const cacheKey = `${paletteName}|${direction}`;
	let ringHex = priceMoveRingHexCache.get(cacheKey);
	if (!ringHex) {
		const palette = CHANGE_COLOR_PALETTES[paletteName];
		const sideColor = direction === 'up' ? palette.gainColor : palette.lossColor;
		ringHex = formatOklchAsHex({
			lightness: 0.8,
			chroma: sideColor.chroma,
			hueDegrees: sideColor.hueDegrees
		});
		priceMoveRingHexCache.set(cacheKey, ringHex);
	}
	return ringHex;
}
