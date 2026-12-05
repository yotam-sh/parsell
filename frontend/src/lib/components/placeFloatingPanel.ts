/**
 * Where a floating panel (the tile details card, the tile menu) goes on screen. Pure geometry,
 * so it is unit-tested without a browser.
 *
 * A panel that describes a tile sits beside the tile, never over it: the viewer keeps seeing
 * the tile they asked about (visual pass 2). It tries the right side, then the left, then below
 * and above, and takes the first that fits inside the viewport. Along that side it lines up with
 * the pointer, so it stays near the eye on a large tile, or with the tile's edge when the tile was
 * reached by keyboard. Only a tile too large for any side (a phone-sized board, one huge tile)
 * falls back to a spot offset from the pointer, which covers part of the tile but never the
 * pointer itself.
 */
import type { ScreenPoint } from './tileInteractions';

/** A rectangle in viewport coordinates (CSS pixels), as `getBoundingClientRect` gives it. */
export interface ScreenRectangle {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export type FloatingPanelSide = 'right' | 'left' | 'below' | 'above' | 'pointer';

export interface FloatingPanelPlacementInputs {
	/** The tile the panel belongs to; `null` places the panel by `pointer` alone. */
	anchorRectangle: ScreenRectangle | null;
	/** The pointer, or `null` when the tile was reached by keyboard. */
	pointer: ScreenPoint | null;
	panelWidth: number;
	panelHeight: number;
	viewportWidth: number;
	viewportHeight: number;
}

export interface FloatingPanelPlacement {
	left: number;
	top: number;
	side: FloatingPanelSide;
}

/** Space between the tile's edge and the panel. */
export const PANEL_GAP_FROM_TILE_PX = 8;
/** Space the panel keeps from the viewport's edges. */
export const PANEL_VIEWPORT_MARGIN_PX = 8;
/** Offset from the pointer when the panel follows it, so it never sits under the cursor. */
export const PANEL_POINTER_OFFSET_PX = 16;
/** How far above the pointer (or along from the tile's corner) the panel's edge starts. */
const PANEL_ALIGNMENT_LEAD_PX = 20;

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

/** Place the panel: beside its tile when any side has room, else offset from the pointer. */
export function placeFloatingPanel(inputs: FloatingPanelPlacementInputs): FloatingPanelPlacement {
	const { anchorRectangle, pointer, panelWidth, panelHeight, viewportWidth, viewportHeight } =
		inputs;
	const margin = PANEL_VIEWPORT_MARGIN_PX;
	const maximumLeft = viewportWidth - panelWidth - margin;
	const maximumTop = viewportHeight - panelHeight - margin;

	if (anchorRectangle) {
		const gap = PANEL_GAP_FROM_TILE_PX;
		// Along a vertical side: line up with the pointer, or with the tile's top by keyboard.
		const alignedTop = clamp(
			pointer ? pointer.y - PANEL_ALIGNMENT_LEAD_PX : anchorRectangle.top,
			margin,
			maximumTop
		);
		// Along a horizontal side: line up with the pointer, or with the tile's left edge.
		const alignedLeft = clamp(
			pointer ? pointer.x - PANEL_ALIGNMENT_LEAD_PX : anchorRectangle.left,
			margin,
			maximumLeft
		);
		const candidates: (FloatingPanelPlacement & { fits: boolean })[] = [
			{
				side: 'right',
				left: anchorRectangle.right + gap,
				top: alignedTop,
				fits: anchorRectangle.right + gap + panelWidth <= viewportWidth - margin
			},
			{
				side: 'left',
				left: anchorRectangle.left - gap - panelWidth,
				top: alignedTop,
				fits: anchorRectangle.left - gap - panelWidth >= margin
			},
			{
				side: 'below',
				left: alignedLeft,
				top: anchorRectangle.bottom + gap,
				fits: anchorRectangle.bottom + gap + panelHeight <= viewportHeight - margin
			},
			{
				side: 'above',
				left: alignedLeft,
				top: anchorRectangle.top - gap - panelHeight,
				fits: anchorRectangle.top - gap - panelHeight >= margin
			}
		];
		const fitting = candidates.find((candidate) => candidate.fits);
		if (fitting) return { side: fitting.side, left: fitting.left, top: fitting.top };
	}

	// No side has room (or no tile): offset from the pointer, flipped away from the edges.
	const point =
		pointer ??
		(anchorRectangle
			? { x: anchorRectangle.left, y: anchorRectangle.top }
			: { x: margin, y: margin });
	const offset = PANEL_POINTER_OFFSET_PX;
	let left = point.x + offset;
	let top = point.y + offset;
	if (left + panelWidth > viewportWidth - margin) left = point.x - offset - panelWidth;
	if (top + panelHeight > viewportHeight - margin) top = point.y - offset - panelHeight;
	return {
		side: 'pointer',
		left: clamp(left, margin, maximumLeft),
		top: clamp(top, margin, maximumTop)
	};
}
