import { describe, expect, it, vi } from 'vitest';
import type { Board, InstrumentProfile } from '#lib/api/types.ts';
import { buildProfile } from '#lib/testing/fixtures.ts';
import {
	addInstrumentToBoardOrder,
	findMissingInstrumentIds,
	GUEST_BOARD_INSTRUMENT_LIMIT,
	GUEST_BOARD_STORAGE_KEY,
	mergeHiddenInstrumentsIntoBoardOrder,
	parseSavedGuestBoard,
	restoreInstrumentToBoardOrder
} from './guestBoardRules';
import {
	CUSTOMIZED_GUEST_BOARD_TITLE,
	GuestBoardStore,
	type GuestBoardDataSource
} from './guestBoardStore.svelte';

/** A `Storage` stand-in backed by a map. */
function createMemoryStorage(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		values,
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value)
	};
}

function profilesNumbered(count: number, prefix = 'S'): InstrumentProfile[] {
	return Array.from({ length: count }, (_, index) =>
		buildProfile({ instrument_id: `XNAS:${prefix}${index}` })
	);
}

const exampleProfiles = [
	buildProfile({ instrument_id: 'XNAS:AAPL' }),
	buildProfile({ instrument_id: 'XTAE:TEVA', sector: 'Health Care' })
];

function createDataSource(catalogue: InstrumentProfile[] = []): GuestBoardDataSource {
	const exampleBoard: Board = {
		title: 'Example board',
		view: 'by_sector',
		instruments: exampleProfiles
	};
	const everything = [...exampleProfiles, ...catalogue];
	return {
		fetchExampleBoard: vi.fn(() => Promise.resolve(exampleBoard)),
		fetchInstrumentProfiles: vi.fn((instrumentIds: readonly string[]) =>
			Promise.resolve(
				instrumentIds.flatMap((id) => everything.filter((profile) => profile.instrument_id === id))
			)
		)
	};
}

function savedBoardIn(storage: ReturnType<typeof createMemoryStorage>) {
	return parseSavedGuestBoard(storage.values.get(GUEST_BOARD_STORAGE_KEY) ?? null);
}

describe('guest board rules', () => {
	it('parses saved boards defensively', () => {
		expect(parseSavedGuestBoard(null)).toBeNull();
		expect(parseSavedGuestBoard('{not json')).toBeNull();
		expect(parseSavedGuestBoard('"a string"')).toBeNull();
		expect(parseSavedGuestBoard('{"instrumentIds":null,"view":"equal"}')).toEqual({
			instrumentIds: null,
			view: 'equal'
		});
		expect(
			parseSavedGuestBoard(
				JSON.stringify({
					instrumentIds: ['XNAS:AAPL', 'TEVA.TA', 'XNAS:AAPL', 7, 'XTAE:TEVA'],
					view: 'sideways'
				})
			)
		).toEqual({ instrumentIds: ['XNAS:AAPL', 'XTAE:TEVA'], view: 'by_sector' });
	});

	it('keeps at most the guest limit from a hand-edited save', () => {
		const tooMany = Array.from({ length: 30 }, (_, index) => `XNAS:S${index}`);
		expect(
			parseSavedGuestBoard(JSON.stringify({ instrumentIds: tooMany, view: 'equal' }))?.instrumentIds
		).toHaveLength(GUEST_BOARD_INSTRUMENT_LIMIT);
	});

	it('adds at the end, refuses duplicates, and stops at the cap', () => {
		expect(addInstrumentToBoardOrder(['XNAS:A'], 'XNAS:B')).toEqual({
			instrumentIds: ['XNAS:A', 'XNAS:B'],
			outcome: 'added'
		});
		expect(addInstrumentToBoardOrder(['XNAS:A'], 'XNAS:A').outcome).toBe('already_on_board');
		const fullBoard = Array.from(
			{ length: GUEST_BOARD_INSTRUMENT_LIMIT },
			(_, index) => `XNAS:S${index}`
		);
		expect(addInstrumentToBoardOrder(fullBoard, 'XNAS:NEW')).toEqual({
			instrumentIds: fullBoard,
			outcome: 'board_full'
		});
	});

	it('restores a removed instrument to its former place', () => {
		expect(restoreInstrumentToBoardOrder(['XNAS:A', 'XNAS:C'], 'XNAS:B', 1).instrumentIds).toEqual([
			'XNAS:A',
			'XNAS:B',
			'XNAS:C'
		]);
	});

	it('keeps hidden instruments after their neighbors when the shown ones change', () => {
		const previous = ['XNAS:A', 'XNAS:B', 'XNAS:GONE', 'XNAS:C'];
		const hidden = ['XNAS:GONE'];
		expect(mergeHiddenInstrumentsIntoBoardOrder(previous, ['XNAS:A', 'XNAS:C'], hidden)).toEqual([
			'XNAS:A',
			'XNAS:GONE',
			'XNAS:C'
		]);
		expect(
			mergeHiddenInstrumentsIntoBoardOrder(
				previous,
				['XNAS:A', 'XNAS:B', 'XNAS:C', 'XNAS:D'],
				hidden
			)
		).toEqual(['XNAS:A', 'XNAS:B', 'XNAS:GONE', 'XNAS:C', 'XNAS:D']);
		expect(mergeHiddenInstrumentsIntoBoardOrder(previous, ['XNAS:C'], hidden)).toEqual([
			'XNAS:GONE',
			'XNAS:C'
		]);
		// No longer hidden and not shown: removed.
		expect(mergeHiddenInstrumentsIntoBoardOrder(previous, ['XNAS:A', 'XNAS:C'], [])).toEqual([
			'XNAS:A',
			'XNAS:C'
		]);
	});

	it('finds requested instruments the API left out', () => {
		expect(
			findMissingInstrumentIds(['XNAS:A', 'XNAS:GONE'], [buildProfile({ instrument_id: 'XNAS:A' })])
		).toEqual(['XNAS:GONE']);
	});
});

describe('GuestBoardStore', () => {
	it('shows the server example board and saves nothing until the guest changes it', async () => {
		const storage = createMemoryStorage();
		const board = new GuestBoardStore(storage, createDataSource());
		await board.load();
		expect(board.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);
		expect(board.title).toBe('Example board');
		expect(board.followsExampleBoard).toBe(true);
		expect(storage.values.size).toBe(0);
	});

	it('saves the guest board (ids, order, view) and restores it on reload', async () => {
		const storage = createMemoryStorage();
		const dataSource = createDataSource([buildProfile({ instrument_id: 'XNAS:NVDA' })]);
		const firstVisit = new GuestBoardStore(storage, dataSource);
		await firstVisit.load();
		firstVisit.addInstrument(buildProfile({ instrument_id: 'XNAS:NVDA' }));
		firstVisit.removeInstrument('XNAS:AAPL');
		firstVisit.setView('equal');
		expect(savedBoardIn(storage)).toEqual({
			instrumentIds: ['XTAE:TEVA', 'XNAS:NVDA'],
			view: 'equal'
		});

		const reload = new GuestBoardStore(storage, dataSource);
		expect(reload.savedInstrumentIds).toEqual(['XTAE:TEVA', 'XNAS:NVDA']);
		await reload.load();
		expect(reload.instrumentIds).toEqual(['XTAE:TEVA', 'XNAS:NVDA']);
		expect(reload.view).toBe('equal');
		expect(reload.title).toBe(CUSTOMIZED_GUEST_BOARD_TITLE);
		expect(dataSource.fetchExampleBoard).toHaveBeenCalledTimes(1);
	});

	it('remembers a view change on the example board without freezing its contents', async () => {
		const storage = createMemoryStorage();
		const board = new GuestBoardStore(storage, createDataSource());
		await board.load();
		board.setView('equal');
		expect(savedBoardIn(storage)).toEqual({ instrumentIds: null, view: 'equal' });
	});

	it('holds at most 25 stocks for a guest', async () => {
		expect(GUEST_BOARD_INSTRUMENT_LIMIT).toBe(25);
		const catalogue = profilesNumbered(30);
		const storage = createMemoryStorage({
			[GUEST_BOARD_STORAGE_KEY]: JSON.stringify({
				instrumentIds: catalogue.slice(0, 24).map((profile) => profile.instrument_id),
				view: 'by_sector'
			})
		});
		const board = new GuestBoardStore(storage, createDataSource(catalogue));
		await board.load();
		expect(board.isFull).toBe(false);
		expect(board.addInstrument(catalogue[24] as InstrumentProfile)).toBe('added');
		expect(board.isFull).toBe(true);
		expect(board.addInstrument(catalogue[25] as InstrumentProfile)).toBe('board_full');
		expect(board.instrumentIds).toHaveLength(GUEST_BOARD_INSTRUMENT_LIMIT);
		expect(savedBoardIn(storage)?.instrumentIds).toHaveLength(GUEST_BOARD_INSTRUMENT_LIMIT);
	});

	it('hides saved instruments the server returns no profile for, without saving', async () => {
		const savedText = JSON.stringify({
			instrumentIds: ['XNAS:AAPL', 'XNAS:GONE', 'XTAE:TEVA'],
			view: 'equal'
		});
		const storage = createMemoryStorage({ [GUEST_BOARD_STORAGE_KEY]: savedText });
		const board = new GuestBoardStore(storage, createDataSource());
		expect(await board.load()).toEqual({ unavailableInstrumentIds: ['XNAS:GONE'] });
		expect(board.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);
		expect(storage.values.get(GUEST_BOARD_STORAGE_KEY)).toBe(savedText);

		// Later saves keep the hidden stock in its place: a gap never deletes it.
		board.setView('by_sector');
		expect(savedBoardIn(storage)?.instrumentIds).toEqual(['XNAS:AAPL', 'XNAS:GONE', 'XTAE:TEVA']);
		board.removeInstrument('XNAS:AAPL');
		expect(savedBoardIn(storage)?.instrumentIds).toEqual(['XNAS:GONE', 'XTAE:TEVA']);
	});

	it('hides instruments the live stream does not know for this visit only', async () => {
		const catalogue = [buildProfile({ instrument_id: 'XNAS:NVDA' })];
		const storage = createMemoryStorage({
			[GUEST_BOARD_STORAGE_KEY]: JSON.stringify({
				instrumentIds: ['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA'],
				view: 'by_sector'
			})
		});
		const board = new GuestBoardStore(storage, createDataSource(catalogue));
		await board.load();
		const hidden = board.hideUnavailableInstruments(['XTAE:TEVA', 'XNAS:NOT_ON_BOARD']);
		expect(hidden.map((profile) => profile.instrument_id)).toEqual(['XTAE:TEVA']);
		expect(board.instrumentIds).toEqual(['XNAS:AAPL', 'XNAS:NVDA']);
		expect(board.instrumentCount).toBe(3);
		board.setView('equal');
		expect(savedBoardIn(storage)?.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA']);

		const nextVisit = new GuestBoardStore(storage, createDataSource(catalogue));
		await nextVisit.load();
		expect(nextVisit.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA']);
	});

	it('hides unknown instruments on the example board without customizing it', async () => {
		const storage = createMemoryStorage();
		const board = new GuestBoardStore(storage, createDataSource());
		await board.load();
		board.hideUnavailableInstruments(['XTAE:TEVA']);
		expect(board.instrumentIds).toEqual(['XNAS:AAPL']);
		expect(board.followsExampleBoard).toBe(true);
		expect(storage.values.size).toBe(0);
	});

	it('removes a hidden instrument from the saved board only when asked', async () => {
		const storage = createMemoryStorage({
			[GUEST_BOARD_STORAGE_KEY]: JSON.stringify({
				instrumentIds: ['XNAS:AAPL', 'XNAS:GONE'],
				view: 'equal'
			})
		});
		const board = new GuestBoardStore(storage, createDataSource());
		await board.load();
		board.removeHiddenInstruments(['XNAS:GONE']);
		expect(board.hiddenInstrumentIds).toEqual([]);
		expect(savedBoardIn(storage)?.instrumentIds).toEqual(['XNAS:AAPL']);
	});

	it('counts hidden instruments toward the guest limit', async () => {
		const catalogue = profilesNumbered(GUEST_BOARD_INSTRUMENT_LIMIT + 1);
		const savedIds = catalogue
			.slice(0, GUEST_BOARD_INSTRUMENT_LIMIT)
			.map((profile) => profile.instrument_id);
		const storage = createMemoryStorage({
			[GUEST_BOARD_STORAGE_KEY]: JSON.stringify({ instrumentIds: savedIds, view: 'equal' })
		});
		const board = new GuestBoardStore(storage, createDataSource(catalogue));
		await board.load();
		board.hideUnavailableInstruments([savedIds[0] as string]);
		expect(board.isFull).toBe(true);
		expect(board.addInstrument(catalogue.at(-1) as InstrumentProfile)).toBe('board_full');
		// Adding the hidden stock itself shows it again.
		expect(board.addInstrument(catalogue[0] as InstrumentProfile)).toBe('added');
		expect(board.hiddenInstrumentIds).toEqual([]);
	});

	it('undoes a removal by putting the stock back in place', async () => {
		const board = new GuestBoardStore(createMemoryStorage(), createDataSource());
		await board.load();
		const removed = board.removeInstrument('XNAS:AAPL');
		expect(removed?.formerIndex).toBe(0);
		expect(board.restoreInstrument(removed as NonNullable<typeof removed>)).toBe('added');
		expect(board.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);
	});

	it('resets to the example board', async () => {
		const storage = createMemoryStorage();
		const board = new GuestBoardStore(storage, createDataSource());
		await board.load();
		board.removeInstrument('XNAS:AAPL');
		await board.resetToExampleBoard();
		expect(board.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);
		expect(board.followsExampleBoard).toBe(true);
		expect(savedBoardIn(storage)?.instrumentIds).toBeNull();
	});

	it('keeps working when the browser refuses storage', async () => {
		const refusingStorage = {
			getItem: () => {
				throw new Error('SecurityError');
			},
			setItem: () => {
				throw new Error('QuotaExceededError');
			}
		};
		const board = new GuestBoardStore(refusingStorage, createDataSource());
		await board.load();
		board.removeInstrument('XNAS:AAPL');
		expect(board.instrumentIds).toEqual(['XTAE:TEVA']);
		expect(board.persistenceWorks).toBe(false);
	});
});
