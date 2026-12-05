import { describe, expect, it } from 'vitest';
import {
	fitTileLabels,
	MAXIMUM_TICKER_FONT_PX,
	MAXIMUM_STATUS_CORNER_MARK_PX,
	MINIMUM_DETAIL_FONT_PX,
	MINIMUM_STATUS_CORNER_MARK_PX,
	MINIMUM_STATUS_CUE_TILE_SIDE_PX,
	MINIMUM_TICKER_FONT_PX,
	type TileLabelInputs
} from './fitTileLabels';

const AAPL_LABELS: Omit<TileLabelInputs, 'width' | 'height'> = {
	tickerLength: 4,
	changeTextLength: 6, // +1.23%
	priceTextLength: 7, // $285.20
	statusBadgeLength: 0,
	hasSessionIcon: false,
	hasStatusCue: false
};

function visibleLines(inputs: TileLabelInputs): string[] {
	const fit = fitTileLabels(inputs);
	return (['showTicker', 'showChange', 'showStatusBadge', 'showPrice', 'showName'] as const)
		.filter((line) => fit[line])
		.map((line) => line.replace('show', '').toLowerCase());
}

describe('fitTileLabels', () => {
	it('shows no text on a tile too small for the ticker', () => {
		expect(visibleLines({ ...AAPL_LABELS, width: 24, height: 18 })).toEqual([]);
	});

	it('shows ticker and change on a small tile', () => {
		expect(visibleLines({ ...AAPL_LABELS, width: 70, height: 44 })).toEqual(['ticker', 'change']);
	});

	it('puts the change beside the ticker on a wide tile with room for one line only', () => {
		const wideShortTile = { ...AAPL_LABELS, width: 110, height: 26 };
		expect(visibleLines(wideShortTile)).toEqual(['ticker', 'change']);
		expect(fitTileLabels(wideShortTile).changeBesideTicker).toBe(true);
		// With room for two lines the change goes under the ticker, as everywhere else.
		expect(fitTileLabels({ ...AAPL_LABELS, width: 110, height: 44 }).changeBesideTicker).toBe(
			false
		);
		// Too narrow for both on one line: the ticker alone.
		expect(visibleLines({ ...AAPL_LABELS, width: 60, height: 26 })).toEqual(['ticker']);
	});

	it('never puts a change beside the ticker without the status cue it needs', () => {
		const delayedShortTile = {
			...AAPL_LABELS,
			width: 110,
			height: 26,
			hasStatusCue: true,
			statusBadgeLength: 11
		};
		const fit = fitTileLabels(delayedShortTile);
		expect(fit.showChange).toBe(true);
		expect(fit.showStatusCue).toBe(true);
	});

	it('keeps a small tile to ticker and change rather than add 10 px lines', () => {
		expect(visibleLines({ ...AAPL_LABELS, width: 96, height: 58 })).toEqual(['ticker', 'change']);
	});

	it('adds price and name as space allows', () => {
		expect(visibleLines({ ...AAPL_LABELS, width: 180, height: 70 })).toEqual([
			'ticker',
			'change',
			'price'
		]);
		expect(visibleLines({ ...AAPL_LABELS, width: 300, height: 220 })).toEqual([
			'ticker',
			'change',
			'price',
			'name'
		]);
	});

	it('never shows a price without the status badge that qualifies it', () => {
		const delayed = { ...AAPL_LABELS, statusBadgeLength: 'Delayed 15m'.length, hasStatusCue: true };
		for (const [width, height] of [
			[60, 40],
			[80, 60],
			[110, 80],
			[140, 100],
			[300, 220]
		] as const) {
			const fit = fitTileLabels({ ...delayed, width, height });
			if (fit.showPrice) expect(fit.showStatusBadge).toBe(true);
		}
		expect(visibleLines({ ...delayed, width: 300, height: 220 })).toEqual([
			'ticker',
			'change',
			'statusbadge',
			'price',
			'name'
		]);
	});

	it('scales fonts with tile size, within bounds', () => {
		const small = fitTileLabels({ ...AAPL_LABELS, width: 60, height: 40 });
		const medium = fitTileLabels({ ...AAPL_LABELS, width: 160, height: 110 });
		const huge = fitTileLabels({ ...AAPL_LABELS, width: 1000, height: 800 });
		expect(small.tickerFontPx).toBeGreaterThanOrEqual(MINIMUM_TICKER_FONT_PX);
		expect(medium.tickerFontPx).toBeGreaterThan(small.tickerFontPx);
		expect(huge.tickerFontPx).toBe(MAXIMUM_TICKER_FONT_PX);
		expect(small.detailFontPx).toBeGreaterThanOrEqual(MINIMUM_DETAIL_FONT_PX);
		expect(huge.detailFontPx).toBeLessThan(huge.tickerFontPx);
	});

	it('shows the session icon only when it fits beside the ticker', () => {
		const extendedHours = { ...AAPL_LABELS, hasSessionIcon: true };
		expect(fitTileLabels({ ...extendedHours, width: 46, height: 40 }).showSessionIcon).toBe(false);
		expect(fitTileLabels({ ...extendedHours, width: 160, height: 110 }).showSessionIcon).toBe(true);
		expect(fitTileLabels({ ...AAPL_LABELS, width: 160, height: 110 }).showSessionIcon).toBe(false);
	});

	it('fits long tickers by shrinking them, then by hiding them', () => {
		const longTicker = { ...AAPL_LABELS, tickerLength: 7 };
		const fit = fitTileLabels({ ...longTicker, width: 80, height: 60 });
		expect(fit.showTicker).toBe(true);
		expect(fit.tickerFontPx * 7 * 0.68).toBeLessThanOrEqual(80 - 8);
		expect(fitTileLabels({ ...longTicker, width: 50, height: 60 }).showTicker).toBe(false);
	});

	it('shows the status cue on every tile that needs one, however small, and only on those', () => {
		const stale = { ...AAPL_LABELS, statusBadgeLength: 'Stale'.length, hasStatusCue: true };
		for (const [width, height] of [
			[MINIMUM_STATUS_CUE_TILE_SIDE_PX, MINIMUM_STATUS_CUE_TILE_SIDE_PX],
			[24, 18],
			[48, 26],
			[70, 44],
			[300, 220]
		] as const) {
			expect(fitTileLabels({ ...stale, width, height }).showStatusCue).toBe(true);
			expect(fitTileLabels({ ...AAPL_LABELS, width, height }).showStatusCue).toBe(false);
		}
	});

	it('shows the change on a small tile with the cue even when the badge does not fit', () => {
		const delayed = { ...AAPL_LABELS, statusBadgeLength: 'Delayed 15m'.length, hasStatusCue: true };
		const fit = fitTileLabels({ ...delayed, width: 70, height: 44 });
		expect(visibleLines({ ...delayed, width: 70, height: 44 })).toEqual(['ticker', 'change']);
		expect(fit.showStatusCue).toBe(true);
	});

	it('never shows a change without the status cue, at any size', () => {
		const stale = { ...AAPL_LABELS, statusBadgeLength: 'Stale'.length, hasStatusCue: true };
		for (let width = 1; width <= 120; width += 1) {
			for (let height = 1; height <= 90; height += 1) {
				const fit = fitTileLabels({ ...stale, width, height });
				if (fit.showChange) expect(fit.showStatusCue, `${width}x${height}`).toBe(true);
			}
		}
		const sliver = fitTileLabels({ ...stale, width: 400, height: 5 });
		expect(sliver.showStatusCue).toBe(false);
		expect(sliver.showChange).toBe(false);
	});

	it('sizes the corner mark with the tile, within bounds', () => {
		const delayed = { ...AAPL_LABELS, hasStatusCue: true };
		expect(fitTileLabels({ ...delayed, width: 8, height: 8 }).statusCornerMarkPx).toBe(
			MINIMUM_STATUS_CORNER_MARK_PX
		);
		expect(fitTileLabels({ ...delayed, width: 300, height: 220 }).statusCornerMarkPx).toBe(
			MAXIMUM_STATUS_CORNER_MARK_PX
		);
	});

	it('shows a name only when it fits whole', () => {
		const narrowTile = {
			width: 100,
			height: 140,
			tickerLength: 4,
			changeTextLength: 6,
			priceTextLength: 7,
			statusBadgeLength: 0,
			hasSessionIcon: false,
			hasStatusCue: false
		};
		expect(fitTileLabels({ ...narrowTile, nameLength: 10 }).showName).toBe(true);
		expect(fitTileLabels({ ...narrowTile, nameLength: 30 }).showName).toBe(false);
	});

	it('uses whole-pixel sizes, so a small re-layout leaves most tiles’ text as it was', () => {
		let unchangedCount = 0;
		let sampleCount = 0;
		for (let width = 60; width <= 400; width += 7) {
			for (let height = 40; height <= 300; height += 11) {
				const before = fitTileLabels({ ...AAPL_LABELS, width, height });
				for (const size of [before.tickerFontPx, before.detailFontPx, before.statusCornerMarkPx]) {
					expect(Number.isInteger(size)).toBe(true);
				}
				// Removing one of 200 tiles moves its neighbours' sides by a pixel or two.
				const after = fitTileLabels({ ...AAPL_LABELS, width: width + 2, height: height + 1 });
				sampleCount += 1;
				if (
					after.tickerFontPx === before.tickerFontPx &&
					after.detailFontPx === before.detailFontPx
				) {
					unchangedCount += 1;
				}
			}
		}
		expect(unchangedCount / sampleCount).toBeGreaterThan(0.8);
	});

	it('estimates "No price" as words, so a small gray tile can still say it beside its ticker', () => {
		// A phone-sized tile: room for one line only, the ticker and a short text beside it.
		const unpricedTile = {
			width: 96,
			height: 32,
			tickerLength: 4,
			changeTextLength: 'No price'.length,
			priceTextLength: 0,
			statusBadgeLength: 0,
			hasSessionIcon: false,
			hasStatusCue: false
		};
		expect(fitTileLabels(unpricedTile).showChange).toBe(false);
		const fit = fitTileLabels({ ...unpricedTile, changeIsWords: true });
		expect(fit.showChange).toBe(true);
		expect(fit.changeBesideTicker).toBe(true);
	});
});
