/**
 * OKLCH color maths: conversion to sRGB, gamut mapping and WCAG contrast.
 *
 * Written by hand (about 80 lines) instead of pulling in a color library, because the tile
 * scale needs only these few operations and every kilobyte counts against the first-load
 * budget (ADR 0005). Formulas: Björn Ottosson's OKLab definition and WCAG 2.2 relative
 * luminance.
 */

/** A color in OKLCH: perceptual lightness 0 to 1, chroma from 0 (gray), hue in degrees. */
export interface OklchColor {
	lightness: number;
	chroma: number;
	hueDegrees: number;
}

/** Linear-light sRGB channels; in gamut when every channel lies within 0 to 1. */
type LinearRgb = readonly [number, number, number];

const GAMUT_TOLERANCE = 1e-4;

function convertOklchToLinearRgb({ lightness, chroma, hueDegrees }: OklchColor): LinearRgb {
	const hueRadians = (hueDegrees * Math.PI) / 180;
	const labA = chroma * Math.cos(hueRadians);
	const labB = chroma * Math.sin(hueRadians);
	const longCone = (lightness + 0.3963377774 * labA + 0.2158037573 * labB) ** 3;
	const mediumCone = (lightness - 0.1055613458 * labA - 0.0638541728 * labB) ** 3;
	const shortCone = (lightness - 0.0894841775 * labA - 1.291485548 * labB) ** 3;
	return [
		4.0767416621 * longCone - 3.3077115913 * mediumCone + 0.2309699292 * shortCone,
		-1.2684380046 * longCone + 2.6097574011 * mediumCone - 0.3413193965 * shortCone,
		-0.0041960863 * longCone - 0.7034186147 * mediumCone + 1.707614701 * shortCone
	];
}

function isInSrgbGamut(channels: LinearRgb): boolean {
	return channels.every((channel) => channel >= -GAMUT_TOLERANCE && channel <= 1 + GAMUT_TOLERANCE);
}

/**
 * Bring a color into the sRGB gamut by lowering its chroma, keeping lightness and hue.
 *
 * Clipping channels instead would shift hue and lightness, which would break the promise
 * that equal steps in change look like equal steps in color.
 */
export function mapOklchIntoSrgbGamut(color: OklchColor): OklchColor {
	if (isInSrgbGamut(convertOklchToLinearRgb(color))) return color;
	let inGamutChroma = 0;
	let outOfGamutChroma = color.chroma;
	for (let step = 0; step < 20; step += 1) {
		const candidateChroma = (inGamutChroma + outOfGamutChroma) / 2;
		if (isInSrgbGamut(convertOklchToLinearRgb({ ...color, chroma: candidateChroma }))) {
			inGamutChroma = candidateChroma;
		} else {
			outOfGamutChroma = candidateChroma;
		}
	}
	return { ...color, chroma: inGamutChroma };
}

function encodeSrgbChannel(linearChannel: number): number {
	const clamped = Math.min(1, Math.max(0, linearChannel));
	return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

/** Format a color as a `#rrggbb` hex string, mapping it into gamut first. */
export function formatOklchAsHex(color: OklchColor): string {
	const channels = convertOklchToLinearRgb(mapOklchIntoSrgbGamut(color));
	return (
		'#' +
		channels
			.map((channel) =>
				Math.round(encodeSrgbChannel(channel) * 255)
					.toString(16)
					.padStart(2, '0')
			)
			.join('')
	);
}

/** WCAG relative luminance (0 for black, 1 for white) of the in-gamut color. */
export function measureRelativeLuminance(color: OklchColor): number {
	// Round-trip through 8-bit hex so the number describes the color the browser paints.
	const hex = formatOklchAsHex(color);
	const [red, green, blue] = [1, 3, 5].map((offset) => {
		const encoded = parseInt(hex.slice(offset, offset + 2), 16) / 255;
		return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio between two colors, from 1 (identical) to 21 (black on white). */
export function measureContrastRatio(first: OklchColor, second: OklchColor): number {
	const firstLuminance = measureRelativeLuminance(first);
	const secondLuminance = measureRelativeLuminance(second);
	const lighter = Math.max(firstLuminance, secondLuminance);
	const darker = Math.min(firstLuminance, secondLuminance);
	return (lighter + 0.05) / (darker + 0.05);
}
