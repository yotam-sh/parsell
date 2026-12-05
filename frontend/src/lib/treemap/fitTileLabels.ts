/**
 * Which labels a tile can show, and at what size (ADR 0008): ticker, then change, on every tile
 * big enough to hold them; name and price as space allows; font size scales with tile size
 * between a minimum and a maximum; text is never rotated. Tiles too small for the ticker show
 * no text; hovering or focusing them shows the tooltip.
 *
 * A tile whose price is not live (delayed, end of day, stale) also carries a status cue drawn on
 * its edge, not in its text, so it survives tiles far too small for the status badge. The cue
 * outranks every text line: a move that looks live is never shown without it.
 *
 * Text widths are estimated from character counts rather than measured, so fitting costs no
 * DOM reads (a layout pass for 200 tiles would blow the re-layout budget). The estimates are
 * deliberately generous; CSS clips with an ellipsis as a backstop.
 */

/** Inner padding between the tile edge and its text. */
export const TILE_TEXT_PADDING_PX = 4;
/** Smallest ticker worth showing; below this a tile shows no text. */
export const MINIMUM_TICKER_FONT_PX = 12;
export const MAXIMUM_TICKER_FONT_PX = 28;
/** Change, status, price and name text. 11 px keeps digits comfortable on a dense board. */
export const MINIMUM_DETAIL_FONT_PX = 11;
export const MAXIMUM_DETAIL_FONT_PX = 16;
/**
 * Price and name need detail text at least this large: on smaller tiles ticker and change are
 * the whole message, and extra 10 px lines only crowd them (the tooltip has the rest).
 */
export const MINIMUM_PRICE_DETAIL_FONT_PX = 12;

/** Average advance of one character, as a fraction of the font size. */
const TICKER_CHARACTER_WIDTH_EM = 0.68; // bold capitals
// Tabular digits, signs and the wider % sign (Inter): 0.644 em measured in the browser (visual
// pass 2), plus a small margin; the clipping check runs over every shot.
const DIGIT_CHARACTER_WIDTH_EM = 0.66;
const NAME_CHARACTER_WIDTH_EM = 0.55; // mixed-case words
const LINE_HEIGHT_EM = 1.2;
/** The status badge has its own padding and a little vertical breathing room. */
const STATUS_BADGE_HORIZONTAL_PADDING_PX = 8;
const STATUS_BADGE_LINE_HEIGHT_EM = 1.5;
/**
 * Smallest tile side on which a status cue can be drawn. Below it the tile shows no change
 * either, so a move is never shown without its status (in practice no text fits there anyway).
 */
export const MINIMUM_STATUS_CUE_TILE_SIDE_PX = 6;
/** The corner mark for delayed and end-of-day prices: a fraction of the shorter side, bounded. */
export const MINIMUM_STATUS_CORNER_MARK_PX = 5;
export const MAXIMUM_STATUS_CORNER_MARK_PX = 16;
const STATUS_CORNER_MARK_SIDE_FRACTION = 0.25;
/**
 * Room a name needs when its length is unknown. With a known length, a name shows only whole:
 * a cut name ("NVIDIA Corp...") reads as noise, and the tooltip always has it.
 */
const MINIMUM_VISIBLE_NAME_CHARACTERS = 12;
/** The session icon sits after the ticker: 0.75 em wide plus a 0.3 em gap. */
const SESSION_ICON_WIDTH_EM = 1.05;

export interface TileLabelInputs {
	width: number;
	height: number;
	tickerLength: number;
	/** Characters in the formatted change, for example 6 for `+1.23%`. */
	changeTextLength: number;
	/**
	 * Whether the change line holds words rather than a signed number: "No price" on a known
	 * stock without a price. Words are narrower than tabular digits, so they are estimated like
	 * a name; with the digit estimate "No price" would leave many small gray tiles unexplained.
	 */
	changeIsWords?: boolean;
	/** Characters in the formatted price, for example 7 for `$285.20`. */
	priceTextLength: number;
	/** Characters in the status badge (`Delayed 15m`), or 0 when the tile has no badge. */
	statusBadgeLength: number;
	/** Whether the tile's session has an icon (pre-market, post-market, overnight). */
	hasSessionIcon: boolean;
	/** Whether the tile's price status needs a cue (delayed, end of day, stale). */
	hasStatusCue: boolean;
	/** Characters in the company name; when given, the name shows only if it fits whole. */
	nameLength?: number;
}

export interface TileLabelFit {
	tickerFontPx: number;
	detailFontPx: number;
	showTicker: boolean;
	showSessionIcon: boolean;
	showChange: boolean;
	showStatusBadge: boolean;
	showPrice: boolean;
	showName: boolean;
	/**
	 * The change sits on the ticker's line instead of under it: a wide, short tile (a phone's
	 * small caps) has room for one line only, and the move matters more than the second line.
	 */
	changeBesideTicker: boolean;
	/** Draw the status cue (dashed edge or corner mark); `false` when the tile needs none. */
	showStatusCue: boolean;
	/** Side of the corner mark, in CSS pixels. */
	statusCornerMarkPx: number;
}

const NOTHING_FITS: Omit<
	TileLabelFit,
	'tickerFontPx' | 'detailFontPx' | 'showStatusCue' | 'statusCornerMarkPx'
> = {
	showTicker: false,
	showSessionIcon: false,
	showChange: false,
	showStatusBadge: false,
	showPrice: false,
	showName: false,
	changeBesideTicker: false
};

/** Space between the ticker and a change beside it. */
const BESIDE_TICKER_GAP_EM = 0.3;

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Decide the labels for one tile.
 *
 * The status cue comes first: it needs no text space, so it shows on any tile at least
 * {@link MINIMUM_STATUS_CUE_TILE_SIDE_PX} on each side; if it cannot be drawn, the change is
 * not shown. Text lines are then added in priority order (ticker, change, status badge, price,
 * name) and fitting stops at the first line that does not fit. So a price never appears without
 * the badge that says it is delayed or stale, and a change never appears without the cue.
 */
export function fitTileLabels(inputs: TileLabelInputs): TileLabelFit {
	const innerWidth = inputs.width - 2 * TILE_TEXT_PADDING_PX;
	const innerHeight = inputs.height - 2 * TILE_TEXT_PADDING_PX;
	// Whole pixels, rounded down (never larger than what fits): after an add or remove most
	// tiles change size only a little, so most keep their font sizes and their text is not laid
	// out again, which keeps the re-layout within its frame budget (ADR 0005).
	const tickerFontPx = Math.floor(
		clamp(
			Math.min(
				innerWidth / Math.max(1, inputs.tickerLength * TICKER_CHARACTER_WIDTH_EM),
				innerHeight * 0.36,
				Math.sqrt(inputs.width * inputs.height) * 0.16
			),
			MINIMUM_TICKER_FONT_PX,
			MAXIMUM_TICKER_FONT_PX
		)
	);
	const detailFontPx = Math.floor(
		clamp(tickerFontPx * 0.72, MINIMUM_DETAIL_FONT_PX, MAXIMUM_DETAIL_FONT_PX)
	);
	const shorterSide = Math.min(inputs.width, inputs.height);
	const statusCueFits = shorterSide >= MINIMUM_STATUS_CUE_TILE_SIDE_PX;
	const fit: TileLabelFit = {
		tickerFontPx,
		detailFontPx,
		...NOTHING_FITS,
		showStatusCue: inputs.hasStatusCue && statusCueFits,
		statusCornerMarkPx: Math.floor(
			clamp(
				shorterSide * STATUS_CORNER_MARK_SIDE_FRACTION,
				MINIMUM_STATUS_CORNER_MARK_PX,
				MAXIMUM_STATUS_CORNER_MARK_PX
			)
		)
	};

	const tickerWidth = inputs.tickerLength * TICKER_CHARACTER_WIDTH_EM * tickerFontPx;
	const tickerLineHeight = tickerFontPx * LINE_HEIGHT_EM;
	if (tickerWidth > innerWidth || tickerLineHeight > innerHeight) return fit;
	fit.showTicker = true;
	fit.showSessionIcon =
		inputs.hasSessionIcon && tickerWidth + SESSION_ICON_WIDTH_EM * tickerFontPx <= innerWidth;
	let usedHeight = tickerLineHeight;

	// Status before the move: without its cue, a change would look live.
	if (inputs.hasStatusCue && !fit.showStatusCue) return fit;

	const detailLineHeight = detailFontPx * LINE_HEIGHT_EM;
	const fitsLine = (textWidth: number, lineHeight: number) =>
		textWidth <= innerWidth && usedHeight + lineHeight <= innerHeight;

	const changeCharacterWidthEm = inputs.changeIsWords
		? NAME_CHARACTER_WIDTH_EM
		: DIGIT_CHARACTER_WIDTH_EM;
	const changeWidth = inputs.changeTextLength * changeCharacterWidthEm * detailFontPx;
	if (!fitsLine(changeWidth, detailLineHeight)) {
		// No room for a second line: a wide enough tile puts the change beside the ticker.
		const tickerLineWidth =
			tickerWidth + (fit.showSessionIcon ? SESSION_ICON_WIDTH_EM * tickerFontPx : 0);
		const besideWidth = tickerLineWidth + BESIDE_TICKER_GAP_EM * tickerFontPx + changeWidth;
		if (besideWidth <= innerWidth && detailLineHeight <= innerHeight) {
			fit.showChange = true;
			fit.changeBesideTicker = true;
		}
		return fit;
	}
	fit.showChange = true;
	usedHeight += detailLineHeight;

	if (inputs.statusBadgeLength > 0) {
		const badgeWidth =
			inputs.statusBadgeLength * NAME_CHARACTER_WIDTH_EM * detailFontPx +
			STATUS_BADGE_HORIZONTAL_PADDING_PX;
		const badgeLineHeight = detailFontPx * STATUS_BADGE_LINE_HEIGHT_EM;
		if (!fitsLine(badgeWidth, badgeLineHeight)) return fit;
		fit.showStatusBadge = true;
		usedHeight += badgeLineHeight;
	}

	if (
		detailFontPx < MINIMUM_PRICE_DETAIL_FONT_PX ||
		!fitsLine(inputs.priceTextLength * DIGIT_CHARACTER_WIDTH_EM * detailFontPx, detailLineHeight)
	) {
		return fit;
	}
	fit.showPrice = true;
	usedHeight += detailLineHeight;

	const nameCharactersNeeded = inputs.nameLength ?? MINIMUM_VISIBLE_NAME_CHARACTERS;
	// The name is the least needed line: it also wants one spare line of room, so a tile that
	// is already full (ticker, change, badge, price) is not packed to the edges.
	fit.showName = fitsLine(
		nameCharactersNeeded * NAME_CHARACTER_WIDTH_EM * detailFontPx,
		detailLineHeight * 2
	);
	return fit;
}
