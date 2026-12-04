/**
 * What a sector header can show in its group's width (ADR 0008): the sector's name, shortened
 * when the full name does not fit ("Communication Services" becomes "Communication"), and its
 * change only when a readable name still fits beside it. A narrow group otherwise shows a
 * one-letter name next to a number ("I +2.29%"), which reads as a glitch. Widths are estimated
 * from character counts, like the tile labels.
 */

/** Average advance of one character in the header, as a fraction of its font size. */
const NAME_CHARACTER_WIDTH_EM = 0.58;
const DIGIT_CHARACTER_WIDTH_EM = 0.62;
/** Space between the name and the change, and the header's side padding, in pixels. */
const NAME_TO_CHANGE_GAP_PX = 8;
const HEADER_SIDE_PADDING_PX = 4;
/** The change shows only if at least this many characters of the name fit beside it. */
const MINIMUM_VISIBLE_NAME_CHARACTERS = 6;

/** Shorter names for the long sector names, used only when the full name does not fit. */
export const SHORT_SECTOR_NAMES: Readonly<Record<string, string>> = {
	'Information Technology': 'Technology',
	'Communication Services': 'Communication',
	'Consumer Discretionary': 'Discretionary',
	'Consumer Staples': 'Staples',
	'ETFs and funds': 'Funds'
};

export interface SectorHeaderInputs {
	/** Group width in CSS pixels. */
	width: number;
	name: string;
	/** Characters of the change as written, including a trailing "*" when the sector has one. */
	changeTextLength: number;
	fontPx: number;
}

export interface SectorHeaderFit {
	/** The name to write: the full name, or its short form when only that fits. */
	label: string;
	showChange: boolean;
}

/** The header's label and whether the change fits beside a readable part of it. */
export function fitSectorHeader(inputs: SectorHeaderInputs): SectorHeaderFit {
	const available = inputs.width - 2 * HEADER_SIDE_PADDING_PX;
	const nameWidth = (name: string) => name.length * NAME_CHARACTER_WIDTH_EM * inputs.fontPx;
	const changeWidth =
		inputs.changeTextLength === 0
			? 0
			: NAME_TO_CHANGE_GAP_PX + inputs.changeTextLength * DIGIT_CHARACTER_WIDTH_EM * inputs.fontPx;
	const shortName = SHORT_SECTOR_NAMES[inputs.name];
	const hasChange = inputs.changeTextLength > 0;

	if (nameWidth(inputs.name) + changeWidth <= available) {
		return { label: inputs.name, showChange: hasChange };
	}
	if (shortName && nameWidth(shortName) + changeWidth <= available) {
		return { label: shortName, showChange: hasChange };
	}
	const label = shortName && nameWidth(shortName) <= available ? shortName : inputs.name;
	const minimumNameWidth = nameWidth(label.slice(0, MINIMUM_VISIBLE_NAME_CHARACTERS));
	// The label ellipsizes; the change stays only if enough of the label is left beside it.
	return { label, showChange: hasChange && minimumNameWidth + changeWidth <= available };
}
