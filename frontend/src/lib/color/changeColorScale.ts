/**
 * The tile color scale (ADR 0008): a diverging scale centred on 0%, losses one hue and gains
 * another, near zero a dark neutral, full strength at ±3%, interpolated in OKLCH. Tiles
 * outside the regular session get a dimmed fill; text keeps at least 4.5:1 contrast on every
 * fill, flipping between light and dark text where needed.
 *
 * Values set by visual passes 1 and 2 (ADR 0008 amendments of 2026-12-04): a calm rose and a
 * calm green of equal lightness and a gray neutral. Each side keeps one fixed hue and ramps
 * chroma and lightness, so no move passes through brown or olive; near zero stays a clean gray.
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

/**
 * The board's own surface (`--board-background-color`): the recessed tray inside the card that
 * the tiles and sector headers sit on. Dimmed fills move toward it.
 */
export const BOARD_BACKGROUND_COLOR: OklchColor = {
	lightness: 0.215,
	chroma: 0.008,
	hueDegrees: 260
};

/** The card around the board (`--card-background-color`). */
export const CARD_SURFACE_COLOR: OklchColor = {
	lightness: 0.255,
	chroma: 0.009,
	hueDegrees: 260
};

/** The raised surface of popovers and the details card (`--raised-background-color`). */
export const RAISED_SURFACE_COLOR: OklchColor = {
	lightness: 0.315,
	chroma: 0.01,
	hueDegrees: 260
};

/**
 * The neutral midpoint: a charcoal with the same faint cool tint as the UI's surfaces. A truly
 * achromatic gray next to cool surfaces reads warm, as a brownish gray; this one reads neutral.
 * Colors blend from it in OKLab, so the scale is continuous through 0%.
 */
const NEUTRAL_CHANGE_COLOR: OklchColor = { lightness: 0.325, chroma: 0.007, hueDegrees: 260 };

export const CHANGE_COLOR_PALETTES: Record<ChangeColorPaletteName, ChangeColorPalette> = {
	red_green: {
		label: 'Red and green',
		// A calm crimson loss and a green gain. Hues sit away from orange and yellow, and small
		// moves get enough chroma to read as wine and green rather than as a gray with a brown or
		// olive cast.
		lossColor: { lightness: 0.535, chroma: 0.155, hueDegrees: 20 },
		gainColor: { lightness: 0.53, chroma: 0.15, hueDegrees: 150 }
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
 * chroma it keeps. Dimming works through lightness only: the fill turns clearly darker but
 * keeps its chroma (as far as the sRGB gamut allows at the lower lightness), so an after-hours
 * gain still reads green and a loss red.
 */
const OFF_HOURS_LIGHTNESS_TOWARD_BACKGROUND = 0.28;
const OFF_HOURS_CHROMA_KEPT = 1;

/**
 * Below 1, small moves get proportionally more color than large ones (strength =
 * (|change| / 3%) ^ exponent). Most daily moves are within ±1%; on a linear scale they all read
 * as the same gray. Chroma rises faster than lightness, so a 0.2% move already reads as its
 * side's hue (a muted wine or green) instead of a dark gray with a brown or olive cast.
 */
const LIGHTNESS_EMPHASIS_EXPONENT = 0.5;
const CHROMA_EMPHASIS_EXPONENT = 0.38;

/**
 * Color fades in (smoothstep) between these moves: up to 0.05% a tile is the clean neutral, and
 * by 0.25% it has its side's full eased color. So a change of a few hundredths of a percent
 * reads as "flat" rather than as a gray with a faint cast, and a quarter-percent move already
 * reads as a color. Still continuous, and a bigger move is always a stronger color.
 */
const NEAR_ZERO_FADE_START_PERCENT = 0.05;
const NEAR_ZERO_FADE_END_PERCENT = 0.25;

/** Smoothstep: 0 at 0, 1 at 1 and above, with zero slope at both ends. */
function smoothstep(fraction: number): number {
	const clamped = Math.min(1, Math.max(0, fraction));
	return clamped * clamped * (3 - 2 * clamped);
}

export const LIGHT_TEXT_COLOR: OklchColor = { lightness: 0.985, chroma: 0, hueDegrees: 0 };
export const DARK_TEXT_COLOR: OklchColor = { lightness: 0.17, chroma: 0.01, hueDegrees: 260 };

/**
 * Blend in OKLab (straight lines, not around the hue circle): lightness by one fraction, the
 * color axes by another. From the faintly cool neutral, a loss passes through cool rose and a
 * gain through teal on the way to their full colors; neither path comes near orange-brown or
 * yellow-olive.
 */
function blendInOklab(
	from: OklchColor,
	to: OklchColor,
	lightnessFraction: number,
	chromaFraction: number
): OklchColor {
	const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
	const fromA = from.chroma * Math.cos(toRadians(from.hueDegrees));
	const fromB = from.chroma * Math.sin(toRadians(from.hueDegrees));
	const toA = to.chroma * Math.cos(toRadians(to.hueDegrees));
	const toB = to.chroma * Math.sin(toRadians(to.hueDegrees));
	const labA = fromA + (toA - fromA) * chromaFraction;
	const labB = fromB + (toB - fromB) * chromaFraction;
	return {
		lightness: from.lightness + (to.lightness - from.lightness) * lightnessFraction,
		chroma: Math.hypot(labA, labB),
		hueDegrees: ((Math.atan2(labB, labA) * 180) / Math.PI + 360) % 360
	};
}

/**
 * The fill for a change percentage, before any session dimming.
 *
 * Blends from the neutral toward the side's full color in OKLab by eased strengths (chroma
 * faster than lightness, see {@link CHROMA_EMPHASIS_EXPONENT}), faded in between
 * {@link NEAR_ZERO_FADE_START_PERCENT} and {@link NEAR_ZERO_FADE_END_PERCENT}. Beyond ±3% the
 * color stays at full strength.
 */
export function colorForChangePercent(
	changePercent: number,
	paletteName: ChangeColorPaletteName
): OklchColor {
	const palette = CHANGE_COLOR_PALETTES[paletteName];
	const sideColor = changePercent < 0 ? palette.lossColor : palette.gainColor;
	const absoluteChange = Math.abs(changePercent);
	const fraction = Math.min(1, absoluteChange / FULL_STRENGTH_CHANGE_PERCENT);
	const nearZeroFade = smoothstep(
		(absoluteChange - NEAR_ZERO_FADE_START_PERCENT) /
			(NEAR_ZERO_FADE_END_PERCENT - NEAR_ZERO_FADE_START_PERCENT)
	);
	return mapOklchIntoSrgbGamut(
		blendInOklab(
			NEUTRAL_CHANGE_COLOR,
			sideColor,
			fraction ** LIGHTNESS_EMPHASIS_EXPONENT * nearZeroFade,
			fraction ** CHROMA_EMPHASIS_EXPONENT * nearZeroFade
		)
	);
}

/** Distance between two colors in OKLab (perceptual difference), for tests and tuning. */
export function measureOklabDistance(first: OklchColor, second: OklchColor): number {
	const toLab = ({ lightness, chroma, hueDegrees }: OklchColor) => [
		lightness,
		chroma * Math.cos((hueDegrees * Math.PI) / 180),
		chroma * Math.sin((hueDegrees * Math.PI) / 180)
	];
	const [firstL, firstA, firstB] = toLab(first) as [number, number, number];
	const [secondL, secondA, secondB] = toLab(second) as [number, number, number];
	return Math.hypot(firstL - secondL, firstA - secondA, firstB - secondB);
}

/** Whether a session's tiles get the dimmed fill: every session except the regular one. */
export function isOffHoursSession(session: TradingSession): boolean {
	return session !== 'regular';
}

/** Dim a fill toward the board background for tiles outside the regular session. */
export function dimFillForOffHours(fill: OklchColor): OklchColor {
	return mapOklchIntoSrgbGamut({
		lightness:
			fill.lightness +
			(BOARD_BACKGROUND_COLOR.lightness - fill.lightness) * OFF_HOURS_LIGHTNESS_TOWARD_BACKGROUND,
		chroma: fill.chroma * OFF_HOURS_CHROMA_KEPT,
		hueDegrees: fill.hueDegrees
	});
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
