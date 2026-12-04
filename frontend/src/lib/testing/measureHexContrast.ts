/**
 * WCAG 2 contrast between two CSS hex colors (`#rrggbb`), for tests that check colors written
 * as hex (the CSS tokens in app.css, change text colors).
 */
function relativeLuminanceOfHex(hex: string): number {
	const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
	const [red, green, blue] = channels.map((channel) =>
		channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
	) as [number, number, number];
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Contrast ratio from 1 to 21, whichever color is lighter. */
export function measureHexContrastRatio(firstHex: string, secondHex: string): number {
	const [lighter, darker] = [
		relativeLuminanceOfHex(firstHex),
		relativeLuminanceOfHex(secondHex)
	].sort((first, second) => second - first) as [number, number];
	return (lighter + 0.05) / (darker + 0.05);
}
