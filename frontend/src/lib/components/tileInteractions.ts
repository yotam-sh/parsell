/**
 * What a tile can ask of its board. One object is passed down instead of a handful of
 * callbacks, so both views (By sector and Equal) wire tiles identically.
 */
import type { InstrumentId } from '#lib/api/types.ts';

/** A screen position (CSS pixels, viewport coordinates) to place a tooltip or popover near. */
export interface ScreenPoint {
	x: number;
	y: number;
}

export interface TileInteractions {
	/** Show the details tooltip for a hovered or focused tile. */
	showDetails: (
		instrumentId: InstrumentId,
		tileElement: HTMLElement,
		pointer: ScreenPoint | null
	) => void;
	/** Keep the tooltip next to the pointer while it moves over the tile. */
	followPointer: (pointer: ScreenPoint) => void;
	hideDetails: (instrumentId: InstrumentId) => void;
	/** Open the tile's small menu (details plus "Remove"); focus returns to `tileElement`. */
	openActions: (
		instrumentId: InstrumentId,
		tileElement: HTMLElement,
		pointer: ScreenPoint | null
	) => void;
	/** Remove the tile right away (Delete or Backspace on a focused tile). */
	removeInstrument: (instrumentId: InstrumentId) => void;
	/** The tile whose details the tooltip shows, for `aria-describedby`. */
	readonly describedInstrumentId: InstrumentId | null;
	/** The tile whose menu is open, for `aria-expanded`. */
	readonly actionsInstrumentId: InstrumentId | null;
	/** Element id of the tooltip. */
	readonly tooltipElementId: string;
}
