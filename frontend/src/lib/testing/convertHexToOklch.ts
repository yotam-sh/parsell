/**
 * The inverse of `formatOklchAsHex`: a CSS hex color (`#rrggbb`) in OKLCH, so tests can measure
 * how far a color token in app.css lies from the tile scale's colors (Björn Ottosson's OKLab
 * matrices). Used by tests only.
 */
import type { OklchColor } from '#lib/color/oklchColor.ts';

function decodeSrgbChannel(encoded: number): number {
	return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
}

/** `#535559` as OKLCH lightness, chroma and hue in degrees. */
export function convertHexToOklch(hex: string): OklchColor {
	const [red, green, blue] = [1, 3, 5].map((start) =>
		decodeSrgbChannel(Number.parseInt(hex.slice(start, start + 2), 16) / 255)
	) as [number, number, number];
	const longCone = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
	const mediumCone = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
	const shortCone = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
	const lightness = 0.2104542553 * longCone + 0.793617785 * mediumCone - 0.0040720468 * shortCone;
	const labA = 1.9779984951 * longCone - 2.428592205 * mediumCone + 0.4505937099 * shortCone;
	const labB = 0.0259040371 * longCone + 0.7827717662 * mediumCone - 0.808675766 * shortCone;
	return {
		lightness,
		chroma: Math.hypot(labA, labB),
		hueDegrees: ((Math.atan2(labB, labA) * 180) / Math.PI + 360) % 360
	};
}
