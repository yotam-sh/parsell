import { describe, expect, it } from 'vitest';
import { buildProfile } from '#lib/testing/fixtures.ts';
import {
	computeWeightedGroupChangePercent,
	ETF_GROUP_NAME,
	layoutTreemapTiles,
	medianOf,
	OTHER_GROUP_NAME,
	resolveTileAreaWeights,
	BASE_AREA_SHARE_OF_LARGEST_TILE,
	summarizeGroupChange,
	areaWeightForMarketCap,
	sectorGroupNameFor,
	type PositionedTile,
	type TreemapLayoutOptions
} from './layoutTreemapTiles';

const LAYOUT_OPTIONS: TreemapLayoutOptions = {
	width: 1200,
	height: 800,
	groupHeaderHeight: 20,
	groupGap: 4,
	tileGap: 2,
	minimumHeaderGroupWidth: 64
};

const mixedBoard = [
	buildProfile({
		instrument_id: 'XNAS:AAPL',
		sector: 'Information Technology',
		market_cap_usd: 4e12
	}),
	buildProfile({
		instrument_id: 'XNAS:MSFT',
		sector: 'Information Technology',
		market_cap_usd: 3e12
	}),
	buildProfile({ instrument_id: 'XNYS:JPM', sector: 'Financials', market_cap_usd: 8e11 }),
	buildProfile({ instrument_id: 'XTAE:LUMI', sector: 'Financials', market_cap_usd: 3e10 }),
	buildProfile({
		instrument_id: 'ARCX:SPY',
		instrument_type: 'etf',
		sector: null,
		market_cap_usd: null
	}),
	buildProfile({ instrument_id: 'XNAS:ZZZ', sector: null, market_cap_usd: 5e10 })
];

function areaOf(tile: PositionedTile): number {
	return tile.width * tile.height;
}

function tileFor(tiles: PositionedTile[], instrumentId: string): PositionedTile {
	const tile = tiles.find((candidate) => candidate.instrumentId === instrumentId);
	if (!tile) throw new Error(`no tile for ${instrumentId}`);
	return tile;
}

describe('sectorGroupNameFor', () => {
	it('puts ETFs and funds in their own group and sectorless stocks in Other', () => {
		expect(sectorGroupNameFor({ instrument_type: 'etf', sector: null })).toBe(ETF_GROUP_NAME);
		expect(sectorGroupNameFor({ instrument_type: 'fund', sector: 'Financials' })).toBe(
			ETF_GROUP_NAME
		);
		expect(sectorGroupNameFor({ instrument_type: 'stock', sector: null })).toBe(OTHER_GROUP_NAME);
		expect(sectorGroupNameFor({ instrument_type: 'stock', sector: 'Energy' })).toBe('Energy');
	});
});

describe('medianOf', () => {
	it('takes the middle value, or the mean of the two middle values', () => {
		expect(medianOf([5, 1, 3])).toBe(3);
		expect(medianOf([4, 1, 3, 2])).toBe(2.5);
	});
});

describe('resolveTileAreaWeights', () => {
	it('sizes known market caps by their square root and unknown ones at the board median, marked estimated', () => {
		const weights = resolveTileAreaWeights(mixedBoard);
		const baseWeight = BASE_AREA_SHARE_OF_LARGEST_TILE * Math.sqrt(4e12);
		expect(weights.get('XNAS:AAPL')).toEqual({
			areaWeight: baseWeight + Math.sqrt(4e12),
			sizeEstimated: false
		});
		// Known caps: 4e12, 3e12, 8e11, 3e10, 5e10; the median weight is the square root of 8e11.
		expect(weights.get('ARCX:SPY')).toEqual({
			areaWeight: baseWeight + Math.sqrt(8e11),
			sizeEstimated: true
		});
	});

	it('gives every tile a base share, so a small company is no sliver, and keeps size order', () => {
		const board = [
			buildProfile({ instrument_id: 'XNAS:NVDA', market_cap_usd: 4.4e12 }),
			buildProfile({ instrument_id: 'XTAE:LUMI', market_cap_usd: 2.9e10 }),
			buildProfile({ instrument_id: 'XTAE:ICL', market_cap_usd: 7.5e9 })
		];
		const weightOf = (instrumentId: string) =>
			resolveTileAreaWeights(board).get(instrumentId)?.areaWeight ?? 0;
		// Square roots alone put ICL at 1/24 of NVDA; the base share keeps it above 1/8.
		expect(weightOf('XTAE:ICL') / weightOf('XNAS:NVDA')).toBeGreaterThan(1 / 8);
		expect(weightOf('XNAS:NVDA')).toBeGreaterThan(weightOf('XTAE:LUMI'));
		expect(weightOf('XTAE:LUMI')).toBeGreaterThan(weightOf('XTAE:ICL'));
	});

	it('keeps the thinnest tile of a mega-cap and small-cap board at least 24 px on a phone', () => {
		const board = [
			...[4.4e12, 4.1e12, 3.6e12, 1.8e12].map((marketCap, index) =>
				buildProfile({
					instrument_id: `XNAS:T${index}`,
					sector: 'Information Technology',
					market_cap_usd: marketCap
				})
			),
			buildProfile({
				instrument_id: 'XTAE:NICE',
				sector: 'Information Technology',
				market_cap_usd: 9e9
			}),
			buildProfile({ instrument_id: 'XNYS:JPM', sector: 'Financials', market_cap_usd: 8.6e11 }),
			buildProfile({ instrument_id: 'XTAE:DSCT', sector: 'Financials', market_cap_usd: 1e10 })
		];
		const { tiles } = layoutTreemapTiles(board, {
			...LAYOUT_OPTIONS,
			width: 344,
			height: 624,
			groupHeaderHeight: 24,
			groupGap: 8,
			tileGap: 3
		});
		for (const tile of tiles) {
			expect(Math.min(tile.width, tile.height), tile.instrumentId).toBeGreaterThanOrEqual(24);
		}
	});

	it('treats zero, negative and non-finite caps as unknown', () => {
		const weights = resolveTileAreaWeights([
			buildProfile({ instrument_id: 'XNAS:AAA', market_cap_usd: 100 }),
			buildProfile({ instrument_id: 'XNAS:BBB', market_cap_usd: 0 }),
			buildProfile({ instrument_id: 'XNAS:CCC', market_cap_usd: Number.NaN })
		]);
		// The median of the one known weight (10) plus the base share of the largest (10).
		const expected = { areaWeight: 10 + 10 * BASE_AREA_SHARE_OF_LARGEST_TILE, sizeEstimated: true };
		expect(weights.get('XNAS:BBB')).toEqual(expected);
		expect(weights.get('XNAS:CCC')).toEqual(expected);
	});

	it('gives every tile the same weight when no market cap is known', () => {
		const weights = resolveTileAreaWeights([
			buildProfile({ instrument_id: 'ARCX:SPY', market_cap_usd: null }),
			buildProfile({ instrument_id: 'XNAS:QQQ', market_cap_usd: null })
		]);
		const sameWeight = { areaWeight: 1 + BASE_AREA_SHARE_OF_LARGEST_TILE, sizeEstimated: true };
		expect([...weights.values()]).toEqual([sameWeight, sameWeight]);
	});
});

describe('layoutTreemapTiles', () => {
	it('places every instrument exactly once, inside the board, without overlaps', () => {
		const { tiles } = layoutTreemapTiles(mixedBoard, LAYOUT_OPTIONS);
		expect(tiles.map((tile) => tile.instrumentId).sort()).toEqual(
			mixedBoard.map((profile) => profile.instrument_id).sort()
		);
		for (const tile of tiles) {
			expect(tile.x).toBeGreaterThanOrEqual(0);
			expect(tile.y).toBeGreaterThanOrEqual(0);
			expect(tile.x + tile.width).toBeLessThanOrEqual(LAYOUT_OPTIONS.width);
			expect(tile.y + tile.height).toBeLessThanOrEqual(LAYOUT_OPTIONS.height);
		}
		for (const first of tiles) {
			for (const second of tiles) {
				if (first === second) continue;
				const overlapWidth =
					Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
				const overlapHeight =
					Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
				expect(overlapWidth > 0 && overlapHeight > 0).toBe(false);
			}
		}
	});

	it('groups tiles by sector, with ETFs and sectorless stocks in their own groups', () => {
		const { tiles, groups } = layoutTreemapTiles(mixedBoard, LAYOUT_OPTIONS);
		expect(groups.map((group) => group.groupName).sort()).toEqual(
			['Financials', 'Information Technology', ETF_GROUP_NAME, OTHER_GROUP_NAME].sort()
		);
		expect(tileFor(tiles, 'ARCX:SPY').groupName).toBe(ETF_GROUP_NAME);
		expect(tileFor(tiles, 'XNAS:ZZZ').groupName).toBe(OTHER_GROUP_NAME);
		const financials = groups.find((group) => group.groupName === 'Financials');
		expect(financials?.members.map((member) => member.instrumentId).sort()).toEqual([
			'XNYS:JPM',
			'XTAE:LUMI'
		]);
	});

	it('makes tile area follow the square root of market cap plus the base share', () => {
		const { tiles } = layoutTreemapTiles(mixedBoard, LAYOUT_OPTIONS);
		const appleToMicrosoft =
			areaOf(tileFor(tiles, 'XNAS:AAPL')) / areaOf(tileFor(tiles, 'XNAS:MSFT'));
		// Weight is sqrt(cap) plus a base of 1/8 of the largest weight (Apple's 2e6 here):
		// (2e6 + 2.5e5) / (1.732e6 + 2.5e5) is about 1.135. Gaps, headers and pixel rounding blur
		// the ratio slightly; it must still hold closely.
		expect(appleToMicrosoft).toBeGreaterThan(1.07);
		expect(appleToMicrosoft).toBeLessThan(1.25);
	});

	it('sizes an unknown market cap like the board median and reports it as estimated', () => {
		const { tiles } = layoutTreemapTiles(mixedBoard, LAYOUT_OPTIONS);
		const etfTile = tileFor(tiles, 'ARCX:SPY');
		expect(etfTile.sizeEstimated).toBe(true);
		expect(tileFor(tiles, 'XNAS:AAPL').sizeEstimated).toBe(false);
		// The median weight is JPM's (square root of 8e11), so SPY's tile is about JPM's size.
		const ratio = areaOf(etfTile) / areaOf(tileFor(tiles, 'XNYS:JPM'));
		expect(ratio).toBeGreaterThan(0.75);
		expect(ratio).toBeLessThan(1.35);
	});

	it('is deterministic and keeps board order for equal sizes', () => {
		const equalBoard = ['XNAS:AAA', 'XNAS:BBB', 'XNAS:CCC', 'XNAS:DDD'].map((instrumentId) =>
			buildProfile({ instrument_id: instrumentId, market_cap_usd: 1e9 })
		);
		const first = layoutTreemapTiles(equalBoard, LAYOUT_OPTIONS);
		const second = layoutTreemapTiles(equalBoard, LAYOUT_OPTIONS);
		expect(second).toEqual(first);
		expect(first.tiles.map((tile) => tile.instrumentId)).toEqual([
			'XNAS:AAA',
			'XNAS:BBB',
			'XNAS:CCC',
			'XNAS:DDD'
		]);
	});

	it('gives headers only to groups with room for one', () => {
		const lopsidedBoard = [
			buildProfile({
				instrument_id: 'XNAS:BIG',
				sector: 'Information Technology',
				market_cap_usd: 4e12
			}),
			buildProfile({ instrument_id: 'XTAE:TINY', sector: 'Real Estate', market_cap_usd: 1e9 })
		];
		// A short, narrow board: the tiny group gets about 1/9 of 300 px, too narrow for a header.
		const { groups } = layoutTreemapTiles(lopsidedBoard, {
			...LAYOUT_OPTIONS,
			width: 300,
			height: 100
		});
		const headerByGroup = Object.fromEntries(
			groups.map((group) => [group.groupName, group.headerVisible])
		);
		expect(headerByGroup).toEqual({ 'Information Technology': true, 'Real Estate': false });
	});

	it('lays out nothing for an empty board or an unmeasured area', () => {
		expect(layoutTreemapTiles([], LAYOUT_OPTIONS)).toEqual({ tiles: [], groups: [] });
		expect(layoutTreemapTiles(mixedBoard, { ...LAYOUT_OPTIONS, width: 0 })).toEqual({
			tiles: [],
			groups: []
		});
	});

	it('lays out 200 tiles quickly enough to run on every board change', () => {
		const largeBoard = Array.from({ length: 200 }, (_, index) =>
			buildProfile({
				instrument_id: `XNAS:T${index}`,
				sector: `Sector ${index % 11}`,
				market_cap_usd: 1e9 * (1 + ((index * 7919) % 4000))
			})
		);
		const startedAt = performance.now();
		const { tiles } = layoutTreemapTiles(largeBoard, LAYOUT_OPTIONS);
		expect(tiles).toHaveLength(200);
		expect(performance.now() - startedAt).toBeLessThan(50);
	});
});

describe('computeWeightedGroupChangePercent', () => {
	it('weights each member by its area weight and skips members without a price', () => {
		expect(
			computeWeightedGroupChangePercent([
				{ areaWeight: 3, changePercent: 2 },
				{ areaWeight: 1, changePercent: -2 },
				{ areaWeight: 100, changePercent: undefined }
			])
		).toBe(1);
	});

	it('is null until some member has a price', () => {
		expect(
			computeWeightedGroupChangePercent([{ areaWeight: 1, changePercent: undefined }])
		).toBeNull();
	});
});

describe('areaWeightForMarketCap', () => {
	it('compresses the range so a small company stays readable next to a mega-cap', () => {
		// $4T against $26B: about 154 times in market cap, about 12.4 times in area.
		const ratio = areaWeightForMarketCap(4e12) / areaWeightForMarketCap(2.6e10);
		expect(ratio).toBeCloseTo(Math.sqrt(4e12 / 2.6e10), 6);
		expect(ratio).toBeLessThan(13);
	});
});

describe('summarizeGroupChange', () => {
	it('averages the moves shown and flags a mix of open and closed markets', () => {
		const summary = summarizeGroupChange([
			{ areaWeight: 3, changePercent: 2, marketIsOpen: true },
			{ areaWeight: 1, changePercent: -2, marketIsOpen: false }
		]);
		expect(summary.changePercent).toBe(1);
		expect(summary.mixesOpenAndClosedMarkets).toBe(true);
	});

	it('does not flag a sector whose markets are all open, or all closed', () => {
		const allOpen = summarizeGroupChange([
			{ areaWeight: 1, changePercent: 1, marketIsOpen: true },
			{ areaWeight: 1, changePercent: 3, marketIsOpen: true }
		]);
		const allClosed = summarizeGroupChange([
			{ areaWeight: 1, changePercent: 1, marketIsOpen: false },
			{ areaWeight: 1, changePercent: undefined, marketIsOpen: undefined }
		]);
		expect(allOpen.mixesOpenAndClosedMarkets).toBe(false);
		expect(allClosed.mixesOpenAndClosedMarkets).toBe(false);
	});

	it('ignores members without a quote when deciding whether markets are mixed', () => {
		const summary = summarizeGroupChange([
			{ areaWeight: 1, changePercent: 1, marketIsOpen: true },
			{ areaWeight: 1, changePercent: undefined, marketIsOpen: undefined }
		]);
		expect(summary.mixesOpenAndClosedMarkets).toBe(false);
	});
});
