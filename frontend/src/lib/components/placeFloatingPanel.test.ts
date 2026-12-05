import { describe, expect, it } from 'vitest';
import {
	PANEL_GAP_FROM_TILE_PX,
	PANEL_VIEWPORT_MARGIN_PX,
	placeFloatingPanel,
	type FloatingPanelPlacementInputs,
	type ScreenRectangle
} from './placeFloatingPanel';

const PANEL = { panelWidth: 300, panelHeight: 240 };
const DESKTOP = { viewportWidth: 1440, viewportHeight: 900 };

function overlaps(
	placement: { left: number; top: number },
	tile: ScreenRectangle,
	size = PANEL
): boolean {
	return (
		placement.left < tile.right &&
		placement.left + size.panelWidth > tile.left &&
		placement.top < tile.bottom &&
		placement.top + size.panelHeight > tile.top
	);
}

function place(overrides: Partial<FloatingPanelPlacementInputs>) {
	return placeFloatingPanel({
		anchorRectangle: null,
		pointer: null,
		...PANEL,
		...DESKTOP,
		...overrides
	});
}

describe('placeFloatingPanel', () => {
	const leftTile = { left: 40, top: 280, right: 350, bottom: 560 };

	it('sits beside the hovered tile, never over it, level with the pointer', () => {
		const placement = place({ anchorRectangle: leftTile, pointer: { x: 170, y: 390 } });
		expect(placement.side).toBe('right');
		expect(placement.left).toBe(leftTile.right + PANEL_GAP_FROM_TILE_PX);
		expect(placement.top).toBeLessThanOrEqual(390);
		expect(placement.top + PANEL.panelHeight).toBeGreaterThan(390);
		expect(overlaps(placement, leftTile)).toBe(false);
	});

	it('flips to the left of a tile at the right edge of the viewport', () => {
		const rightTile = { left: 1250, top: 280, right: 1400, bottom: 540 };
		const placement = place({ anchorRectangle: rightTile, pointer: { x: 1300, y: 400 } });
		expect(placement.side).toBe('left');
		expect(placement.left + PANEL.panelWidth).toBe(rightTile.left - PANEL_GAP_FROM_TILE_PX);
		expect(overlaps(placement, rightTile)).toBe(false);
	});

	it('goes below a tile as wide as the viewport, or above when the bottom is full', () => {
		const wideTopTile = { left: 20, top: 100, right: 1420, bottom: 400 };
		const below = place({ anchorRectangle: wideTopTile, pointer: { x: 700, y: 200 } });
		expect(below.side).toBe('below');
		expect(overlaps(below, wideTopTile)).toBe(false);

		const wideBottomTile = { left: 20, top: 500, right: 1420, bottom: 880 };
		const above = place({ anchorRectangle: wideBottomTile, pointer: { x: 700, y: 600 } });
		expect(above.side).toBe('above');
		expect(overlaps(above, wideBottomTile)).toBe(false);
	});

	it('lines up with the tile itself when it was reached by keyboard', () => {
		const placement = place({ anchorRectangle: leftTile, pointer: null });
		expect(placement.side).toBe('right');
		expect(placement.top).toBe(leftTile.top);
	});

	it('falls back to an offset from the pointer on a tile larger than any free side, off the pointer', () => {
		const phone = { viewportWidth: 390, viewportHeight: 844 };
		const hugeTile = { left: 10, top: 150, right: 380, bottom: 700 };
		const pointer = { x: 120, y: 300 };
		const placement = place({ anchorRectangle: hugeTile, pointer, ...phone, panelWidth: 300 });
		expect(placement.side).toBe('pointer');
		const coversPointer =
			pointer.x >= placement.left &&
			pointer.x <= placement.left + 300 &&
			pointer.y >= placement.top &&
			pointer.y <= placement.top + PANEL.panelHeight;
		expect(coversPointer).toBe(false);
	});

	it('always stays inside the viewport margins', () => {
		for (const pointer of [
			{ x: 5, y: 5 },
			{ x: 1435, y: 895 },
			{ x: 720, y: 890 }
		]) {
			for (const anchorRectangle of [null, { left: 0, top: 0, right: 1440, bottom: 900 }]) {
				const placement = place({ anchorRectangle, pointer });
				expect(placement.left).toBeGreaterThanOrEqual(PANEL_VIEWPORT_MARGIN_PX);
				expect(placement.top).toBeGreaterThanOrEqual(PANEL_VIEWPORT_MARGIN_PX);
				expect(placement.left + PANEL.panelWidth).toBeLessThanOrEqual(
					DESKTOP.viewportWidth - PANEL_VIEWPORT_MARGIN_PX
				);
				expect(placement.top + PANEL.panelHeight).toBeLessThanOrEqual(
					DESKTOP.viewportHeight - PANEL_VIEWPORT_MARGIN_PX
				);
			}
		}
	});
});
