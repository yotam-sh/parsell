/**
 * What a sector header can show in its group's width (ADR 0008): the sector's name always
 * (ellipsized when long), and its change only when a readable part of the name still fits
 * beside it. A narrow group otherwise shows a one-letter name next to a number ("I +2.29%"),
 * which reads as a glitch. Widths are estimated from character counts, like the tile labels.
 */

/** Average advance of one character in the header, as a fraction of its font size. */
const NAME_CHARACTER_WIDTH_EM = 0.58;
const DIGIT_CHARACTER_WIDTH_EM = 0.62;
/** Space between the name and the change, and the header's side padding, in pixels. */
const NAME_TO_CHANGE_GAP_PX = 8;
const HEADER_SIDE_PADDING_PX = 4;
/** The change shows only if at least this many characters of the name fit beside it. */
const MINIMUM_VISIBLE_NAME_CHARACTERS = 6;

export interface SectorHeaderInputs {
	/** Group width in CSS pixels. */
	width: number;
	nameLength: number;
	/** Characters of the change as written, including a trailing "*" when the sector has one. */
	changeTextLength: number;
	fontPx: number;
}

/** Whether the header has room for the change beside a readable part of the name. */
export function fitSectorHeader(inputs: SectorHeaderInputs): { showChange: boolean } {
	if (inputs.changeTextLength === 0) return { showChange: false };
	const changeWidth = inputs.changeTextLength * DIGIT_CHARACTER_WIDTH_EM * inputs.fontPx;
	const minimumNameWidth =
		Math.min(inputs.nameLength, MINIMUM_VISIBLE_NAME_CHARACTERS) *
		NAME_CHARACTER_WIDTH_EM *
		inputs.fontPx;
	const available = inputs.width - 2 * HEADER_SIDE_PADDING_PX;
	return { showChange: available >= minimumNameWidth + NAME_TO_CHANGE_GAP_PX + changeWidth };
}
