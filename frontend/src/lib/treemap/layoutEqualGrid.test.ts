import { describe, expect, it } from 'vitest';
import { layoutEqualGrid, type EqualGridOptions } from './layoutEqualGrid';

const GRID_OPTIONS: Omit<EqualGridOptions, 'width' | 'height'> = {
	gap: 3,
	minimumTileWidth: 88,
	minimumTileHeight: 64,
	preferredAspectRatio: 1.5
};

describe('layoutEqualGrid', () => {
	it('fills a desktop board with landscape tiles and no scrolling', () => {
		const grid = layoutEqualGrid(20, { ...GRID_OPTIONS, width: 1408, height: 780 });
		expect(grid.columns).toBe(5);
		expect(grid.rows).toBe(4);
		expect(grid.tileWidth).toBeGreaterThan(grid.tileHeight);
		expect(grid.contentHeight).toBeLessThanOrEqual(780);
	});

	it('uses fewer columns on a phone, keeping tiles above the minimum size', () => {
		const grid = layoutEqualGrid(20, { ...GRID_OPTIONS, width: 374, height: 620 });
		expect(grid.columns).toBe(3);
		expect(grid.tileWidth).toBeGreaterThanOrEqual(GRID_OPTIONS.minimumTileWidth);
		expect(grid.tileHeight).toBeGreaterThanOrEqual(GRID_OPTIONS.minimumTileHeight);
	});

	it('scrolls instead of shrinking tiles below the minimum', () => {
		const grid = layoutEqualGrid(200, { ...GRID_OPTIONS, width: 374, height: 620 });
		expect(grid.tileWidth).toBeGreaterThanOrEqual(GRID_OPTIONS.minimumTileWidth);
		expect(grid.tileHeight).toBeGreaterThanOrEqual(GRID_OPTIONS.minimumTileHeight);
		expect(grid.columns * grid.rows).toBeGreaterThanOrEqual(200);
		expect(grid.contentHeight).toBeGreaterThan(620);
	});

	it('never stretches a few tiles into tall slivers', () => {
		const grid = layoutEqualGrid(2, { ...GRID_OPTIONS, width: 400, height: 900 });
		expect(grid.tileHeight).toBeLessThanOrEqual(grid.tileWidth);
	});

	it('handles an empty board', () => {
		expect(layoutEqualGrid(0, { ...GRID_OPTIONS, width: 400, height: 400 }).rows).toBe(0);
	});
});
