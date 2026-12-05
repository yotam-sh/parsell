/**
 * The By sector view's layout (ADR 0008): instruments grouped by sector, tile area
 * proportional to the square root of market cap in US dollars, arranged by `d3-hierarchy`'s
 * squarified treemap so tiles stay close to square and labels stay readable.
 *
 * Only the layout maths comes from d3; rendering is DOM tiles (ADR 0005).
 */
import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from 'd3-hierarchy';
import type { InstrumentId, InstrumentProfile } from '#lib/api/types.ts';

/** The fields of a profile the layout needs. */
export type TreemapInstrument = Pick<
	InstrumentProfile,
	'instrument_id' | 'sector' | 'instrument_type' | 'market_cap_usd'
>;

/** Group for ETFs and funds, which have no sector (ADR 0008). */
export const ETF_GROUP_NAME = 'ETFs and funds';

/** Group for stocks whose sector is unknown (ADR 0008). */
export const OTHER_GROUP_NAME = 'Other';

/** The sector group an instrument belongs to in the By sector view. */
export function sectorGroupNameFor(
	instrument: Pick<TreemapInstrument, 'sector' | 'instrument_type'>
): string {
	if (instrument.instrument_type !== 'stock') return ETF_GROUP_NAME;
	return instrument.sector ?? OTHER_GROUP_NAME;
}

/** How much area a tile gets, and whether that area is a stand-in for an unknown market cap. */
export interface TileAreaWeight {
	areaWeight: number;
	sizeEstimated: boolean;
}

function isKnownMarketCap(marketCapUsd: number | null): marketCapUsd is number {
	return marketCapUsd !== null && Number.isFinite(marketCapUsd) && marketCapUsd > 0;
}

/**
 * A tile's area weight for a known market cap: its square root (owner decision 2026-12-04,
 * ADR 0008 amendment). Bigger companies still get bigger tiles, but the range is compressed:
 * on a board mixing a $4T company with a $26B one, the smaller tile is about 1/13 of the
 * larger instead of 1/150, so every stock the user chose stays readable. Tooltips still show
 * the real market cap.
 */
export function areaWeightForMarketCap(marketCapUsd: number): number {
	return Math.sqrt(marketCapUsd);
}

/** Median of a non-empty list of numbers. */
export function medianOf(values: readonly number[]): number {
	const sorted = [...values].sort((first, second) => first - second);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1
		? (sorted[middle] as number)
		: ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/**
 * Every tile's weight starts from this share of the board's largest weight (visual pass 2,
 * proposed ADR 0008 amendment). Without it, a USD 9 billion company next to a USD 4.4 trillion
 * one became a sliver 7 px wide on a phone, too thin to label or to tap. With it, the smallest
 * tile on the example board is at least 24 px on its short side on a phone (the WCAG 2.2 target
 * size) and 43 px on a desktop, and order is kept: a bigger company still gets a bigger tile.
 */
export const BASE_AREA_SHARE_OF_LARGEST_TILE = 0.125;

/**
 * Each instrument's area weight: `areaWeightForMarketCap` of its USD market cap, or the board's
 * median weight when the cap is unknown (ETFs, data gaps), plus a base share of the largest
 * weight ({@link BASE_AREA_SHARE_OF_LARGEST_TILE}) so no tile becomes a sliver. The median keeps
 * the user's choice visible instead of hiding the tile or shrinking it to nothing; the tooltip
 * then says the size is estimated (ADR 0008). When no market cap on the board is known, every
 * tile gets the same weight.
 */
export function resolveTileAreaWeights(
	instruments: readonly TreemapInstrument[]
): Map<InstrumentId, TileAreaWeight> {
	const knownAreaWeights = instruments
		.map((instrument) => instrument.market_cap_usd)
		.filter(isKnownMarketCap)
		.map(areaWeightForMarketCap);
	const fallbackWeight = knownAreaWeights.length > 0 ? medianOf(knownAreaWeights) : 1;
	const baseWeight =
		BASE_AREA_SHARE_OF_LARGEST_TILE * Math.max(fallbackWeight, ...knownAreaWeights);
	return new Map(
		instruments.map((instrument) => [
			instrument.instrument_id,
			isKnownMarketCap(instrument.market_cap_usd)
				? {
						areaWeight: baseWeight + areaWeightForMarketCap(instrument.market_cap_usd),
						sizeEstimated: false
					}
				: { areaWeight: baseWeight + fallbackWeight, sizeEstimated: true }
		])
	);
}

/** Pixel geometry and spacing for a treemap layout. */
export interface TreemapLayoutOptions {
	width: number;
	height: number;
	/** Height of a sector header strip. */
	groupHeaderHeight: number;
	/** Space between sector groups. */
	groupGap: number;
	/** Space between tiles inside a group. */
	tileGap: number;
	/** Groups narrower than this get no header: there is no room to read one. */
	minimumHeaderGroupWidth: number;
}

/** A tile placed on the board. */
export interface PositionedTile<Instrument extends TreemapInstrument = TreemapInstrument> {
	instrumentId: InstrumentId;
	instrument: Instrument;
	groupName: string;
	x: number;
	y: number;
	width: number;
	height: number;
	areaWeight: number;
	sizeEstimated: boolean;
}

/** A sector group placed on the board, with its header strip when there is room for one. */
export interface PositionedGroup {
	groupName: string;
	x: number;
	y: number;
	width: number;
	height: number;
	headerVisible: boolean;
	members: { instrumentId: InstrumentId; areaWeight: number }[];
}

export interface TreemapLayout<Instrument extends TreemapInstrument = TreemapInstrument> {
	tiles: PositionedTile<Instrument>[];
	groups: PositionedGroup[];
}

interface LayoutDatum<Instrument> {
	name: string;
	/** Set on tiles (leaves) only. */
	instrument?: Instrument;
	/** Position on the board, used to break ties so equal sizes keep the user's order. */
	boardIndex: number;
	areaWeight: number;
	sizeEstimated: boolean;
	children?: LayoutDatum<Instrument>[];
}

/**
 * Lay out instruments as a sector-grouped squarified treemap.
 *
 * Groups and tiles are ordered largest first, ties broken by board order, so the layout is
 * deterministic: the same board and size always give the same picture. Price ticks never move
 * tiles because area depends on market cap only, never on price.
 */
export function layoutTreemapTiles<Instrument extends TreemapInstrument>(
	instruments: readonly Instrument[],
	options: TreemapLayoutOptions
): TreemapLayout<Instrument> {
	if (instruments.length === 0 || options.width <= 0 || options.height <= 0) {
		return { tiles: [], groups: [] };
	}
	const areaWeights = resolveTileAreaWeights(instruments);
	const groupsByName = new Map<string, LayoutDatum<Instrument>>();
	instruments.forEach((instrument, boardIndex) => {
		const groupName = sectorGroupNameFor(instrument);
		let group = groupsByName.get(groupName);
		if (!group) {
			group = { name: groupName, boardIndex, areaWeight: 0, sizeEstimated: false, children: [] };
			groupsByName.set(groupName, group);
		}
		const weight = areaWeights.get(instrument.instrument_id) as TileAreaWeight;
		group.children?.push({
			name: instrument.instrument_id,
			instrument,
			boardIndex,
			areaWeight: weight.areaWeight,
			sizeEstimated: weight.sizeEstimated
		});
	});

	const rootNode = hierarchy<LayoutDatum<Instrument>>({
		name: 'board',
		boardIndex: 0,
		areaWeight: 0,
		sizeEstimated: false,
		children: [...groupsByName.values()]
	})
		.sum((datum) => (datum.children ? 0 : datum.areaWeight))
		.sort(
			(first, second) =>
				(second.value ?? 0) - (first.value ?? 0) || first.data.boardIndex - second.data.boardIndex
		);

	const isGroupLargeEnoughForHeader = (
		node: HierarchyRectangularNode<LayoutDatum<Instrument>>
	): boolean =>
		node.x1 - node.x0 >= options.minimumHeaderGroupWidth &&
		node.y1 - node.y0 >= options.groupHeaderHeight * 2.5;

	const laidOutRoot = treemap<LayoutDatum<Instrument>>()
		.tile(treemapSquarify)
		.size([options.width, options.height])
		.paddingInner((node) => (node.depth === 0 ? options.groupGap : options.tileGap))
		// d3 sets a node's rectangle before asking for its padding, so the header can depend
		// on whether the group has room for it.
		.paddingTop((node) =>
			node.depth === 1 && isGroupLargeEnoughForHeader(node) ? options.groupHeaderHeight : 0
		)
		.round(true)(rootNode);

	const groups: PositionedGroup[] = (laidOutRoot.children ?? []).map((groupNode) => ({
		groupName: groupNode.data.name,
		x: groupNode.x0,
		y: groupNode.y0,
		width: groupNode.x1 - groupNode.x0,
		height: groupNode.y1 - groupNode.y0,
		headerVisible: isGroupLargeEnoughForHeader(groupNode),
		members: (groupNode.children ?? []).map((tileNode) => ({
			instrumentId: tileNode.data.name,
			areaWeight: tileNode.data.areaWeight
		}))
	}));
	const tiles: PositionedTile<Instrument>[] = laidOutRoot.leaves().map((tileNode) => ({
		instrumentId: tileNode.data.name,
		instrument: tileNode.data.instrument as Instrument,
		groupName: tileNode.parent?.data.name ?? OTHER_GROUP_NAME,
		x: tileNode.x0,
		y: tileNode.y0,
		width: Math.max(0, tileNode.x1 - tileNode.x0),
		height: Math.max(0, tileNode.y1 - tileNode.y0),
		areaWeight: tileNode.data.areaWeight,
		sizeEstimated: tileNode.data.sizeEstimated
	}));
	return { tiles, groups };
}

/**
 * A sector's combined change, weighted by the same area weights the tiles use, over members
 * that have a price: the average of what the viewer sees. `null` when none has one yet.
 */
export function computeWeightedGroupChangePercent(
	members: readonly { areaWeight: number; changePercent: number | undefined }[]
): number | null {
	let weightedSum = 0;
	let totalWeight = 0;
	for (const member of members) {
		if (member.changePercent === undefined) continue;
		weightedSum += member.changePercent * member.areaWeight;
		totalWeight += member.areaWeight;
	}
	return totalWeight > 0 ? weightedSum / totalWeight : null;
}

/** A sector header's number, and whether it blends markets that are open with closed ones. */
export interface GroupChangeSummary {
	changePercent: number | null;
	mixesOpenAndClosedMarkets: boolean;
}

/**
 * Summarize a sector for its header (owner decision 2026-12-04): the area-weighted average of
 * the moves its tiles show, plus whether that average mixes open markets with closed ones (a
 * closed market contributes its last session's move), so the header can say so.
 */
export function summarizeGroupChange(
	members: readonly {
		areaWeight: number;
		changePercent: number | undefined;
		/** `undefined` while the member has no quote yet. */
		marketIsOpen: boolean | undefined;
	}[]
): GroupChangeSummary {
	const pricedMembers = members.filter((member) => member.changePercent !== undefined);
	const hasOpenMarket = pricedMembers.some((member) => member.marketIsOpen === true);
	const hasClosedMarket = pricedMembers.some((member) => member.marketIsOpen === false);
	return {
		changePercent: computeWeightedGroupChangePercent(members),
		mixesOpenAndClosedMarkets: hasOpenMarket && hasClosedMarket
	};
}
