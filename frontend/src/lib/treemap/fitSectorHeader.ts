/**
 * What a sector header can show in its group's width (ADR 0008): the sector's name, shortened
 * when the full name does not fit ("Communication Services" becomes "Communication", then
 * "Comms"), and its change only when a whole name still fits beside it. A narrow group would
 * otherwise show a one-letter name next to a number ("I +2.29%"), which reads as a glitch.
 * Widths are estimated from character counts, like the tile labels.
 */

/** Average advance of one character in the header, as a fraction of its font size. */
const NAME_CHARACTER_WIDTH_EM = 0.58;
const DIGIT_CHARACTER_WIDTH_EM = 0.62;
/** Space between the name and the change, and the header's side padding, in pixels. */
const NAME_TO_CHANGE_GAP_PX = 8;
const HEADER_SIDE_PADDING_PX = 4;

/** Shorter forms of long sector names, longest first; used only when the full name does not fit. */
export const SHORT_SECTOR_NAMES: Readonly<Record<string, readonly string[]>> = {
	'Information Technology': ['Technology', 'Tech'],
	'Communication Services': ['Communication', 'Comms'],
	'Consumer Discretionary': ['Discretionary'],
	'Consumer Staples': ['Staples'],
	'Health Care': ['Health'],
	'ETFs and funds': ['Funds']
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
	/** The name to write: the full name, or the longest short form that fits. */
	label: string;
	showChange: boolean;
	/**
	 * No form of the name fits at the header's size: write it a step smaller (12 px) rather
	 * than cut it with an ellipsis ("Industri..."); the ellipsis stays only as a backstop.
	 */
	compact: boolean;
}

/**
 * The header's label and whether its change fits: the longest form of the name that fits with
 * the change; otherwise the longest form that fits alone, without the change; otherwise the
 * shortest form, ellipsized.
 */
export function fitSectorHeader(inputs: SectorHeaderInputs): SectorHeaderFit {
	const available = inputs.width - 2 * HEADER_SIDE_PADDING_PX;
	const nameWidth = (name: string) => name.length * NAME_CHARACTER_WIDTH_EM * inputs.fontPx;
	const hasChange = inputs.changeTextLength > 0;
	const changeWidth = hasChange
		? NAME_TO_CHANGE_GAP_PX + inputs.changeTextLength * DIGIT_CHARACTER_WIDTH_EM * inputs.fontPx
		: 0;
	const candidates = [inputs.name, ...(SHORT_SECTOR_NAMES[inputs.name] ?? [])];

	const withChange = candidates.find((name) => nameWidth(name) + changeWidth <= available);
	if (withChange) return { label: withChange, showChange: hasChange, compact: false };
	const alone = candidates.find((name) => nameWidth(name) <= available);
	if (alone) return { label: alone, showChange: false, compact: false };
	return {
		label: candidates[candidates.length - 1] ?? inputs.name,
		showChange: false,
		compact: true
	};
}
