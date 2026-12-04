/**
 * The Equal view's grid (ADR 0008): equal tiles in board order. Computed here rather than left
 * to CSS auto-fill so every tile's pixel size is known for label fitting, and so the grid fills
 * the board without a ragged, half-empty last row when it can.
 */

export interface EqualGridOptions {
	width: number;
	height: number;
	gap: number;
	/**
	 * The smallest readable tile (ADR 0008 asks for one on small screens). When the board
	 * cannot fit every tile at this size, the grid grows taller and scrolls.
	 */
	minimumTileWidth: number;
	minimumTileHeight: number;
	/** Preferred width-to-height ratio; tickers and numbers read best on landscape tiles. */
	preferredAspectRatio: number;
}

export interface EqualGridLayout {
	columns: number;
	rows: number;
	tileWidth: number;
	tileHeight: number;
	/** Total grid height; larger than the board height when the grid scrolls. */
	contentHeight: number;
}

/** Choose the column count that gives the largest well-proportioned tiles. */
export function layoutEqualGrid(tileCount: number, options: EqualGridOptions): EqualGridLayout {
	const { width, height, gap, minimumTileWidth, minimumTileHeight, preferredAspectRatio } = options;
	if (tileCount === 0 || width <= 0 || height <= 0) {
		return { columns: 1, rows: 0, tileWidth: 0, tileHeight: 0, contentHeight: 0 };
	}
	const tileWidthFor = (columns: number) => (width - gap * (columns - 1)) / columns;

	let bestFit: EqualGridLayout | null = null;
	let bestUsableSize = -1;
	for (let columns = 1; columns <= tileCount; columns += 1) {
		const tileWidth = tileWidthFor(columns);
		if (tileWidth < minimumTileWidth && columns > 1) break;
		const rows = Math.ceil(tileCount / columns);
		const stretchedTileHeight = (height - gap * (rows - 1)) / rows;
		if (stretchedTileHeight < minimumTileHeight) continue;
		// Do not stretch tiles into tall slivers: cap the height at a square.
		const tileHeight = Math.min(stretchedTileHeight, tileWidth);
		// Usable size: the largest preferred-ratio box that fits inside the tile.
		const usableSize = Math.min(tileWidth / preferredAspectRatio, tileHeight);
		if (usableSize > bestUsableSize) {
			bestUsableSize = usableSize;
			bestFit = {
				columns,
				rows,
				tileWidth,
				tileHeight,
				contentHeight: rows * tileHeight + gap * (rows - 1)
			};
		}
	}
	if (bestFit) return bestFit;

	// Every tile cannot fit on screen at the minimum size: use as many columns as the minimum
	// width allows and let the grid scroll.
	const columns = Math.max(1, Math.floor((width + gap) / (minimumTileWidth + gap)));
	const rows = Math.ceil(tileCount / columns);
	const tileWidth = tileWidthFor(columns);
	const tileHeight = Math.max(minimumTileHeight, tileWidth / preferredAspectRatio);
	return {
		columns,
		rows,
		tileWidth,
		tileHeight,
		contentHeight: rows * tileHeight + gap * (rows - 1)
	};
}
