/**
 * The guest board's rules and its saved form in `localStorage` (ADR 0007). Pure functions, so
 * the cap, ordering and parsing rules are unit-tested without a browser.
 *
 * Guests keep one board in their browser. Until they change its instruments it follows the
 * server's example board (saved `instrumentIds` is `null`), so the example can change without a
 * frontend release; once they add or remove a stock, their own list is saved.
 */
import type { BoardView, InstrumentId } from '#lib/api/types.ts';

/**
 * Most instruments a guest board holds; protects the free data quotas (ADR 0007). 25, not 20
 * (owner decision 2026-12-04): the example board has 20 stocks, so a first-time guest can add
 * five of their own without removing any.
 */
export const GUEST_BOARD_INSTRUMENT_LIMIT = 25;

/** Versioned, so a future format can migrate or discard old saves deliberately. */
export const GUEST_BOARD_STORAGE_KEY = 'parsell.guestBoard.v1';

/** What the browser keeps for a guest. */
export interface SavedGuestBoard {
	/** The guest's instruments in board order, or `null` while they still use the example. */
	instrumentIds: InstrumentId[] | null;
	view: BoardView;
}

/** Same pattern as the backend's `INSTRUMENT_ID_PATTERN`: `MIC:TICKER`. */
const INSTRUMENT_ID_PATTERN = /^[A-Z0-9]{4}:[A-Z0-9][A-Z0-9.-]{0,19}$/;

/** Whether `candidate` is a well-formed `MIC:TICKER` identifier. */
export function isValidInstrumentId(candidate: unknown): candidate is InstrumentId {
	return typeof candidate === 'string' && INSTRUMENT_ID_PATTERN.test(candidate);
}

function isBoardView(candidate: unknown): candidate is BoardView {
	return candidate === 'by_sector' || candidate === 'equal';
}

/**
 * Read a saved board, tolerating anything a browser might hold: missing, malformed or
 * hand-edited data yields `null` (start from the example) or a cleaned board (invalid
 * identifiers and duplicates dropped, at most the guest limit kept).
 */
export function parseSavedGuestBoard(storedText: string | null): SavedGuestBoard | null {
	if (!storedText) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(storedText);
	} catch {
		return null;
	}
	if (typeof parsed !== 'object' || parsed === null) return null;
	const record = parsed as Record<string, unknown>;
	const view = isBoardView(record.view) ? record.view : 'by_sector';
	if (!Array.isArray(record.instrumentIds)) return { instrumentIds: null, view };
	const instrumentIds = [...new Set(record.instrumentIds.filter(isValidInstrumentId))].slice(
		0,
		GUEST_BOARD_INSTRUMENT_LIMIT
	);
	return { instrumentIds, view };
}

/** The text stored for a guest board. */
export function serializeSavedGuestBoard(board: SavedGuestBoard): string {
	return JSON.stringify({ instrumentIds: board.instrumentIds, view: board.view });
}

/** Why an add did or did not happen. */
export type AddInstrumentOutcome = 'added' | 'already_on_board' | 'board_full';

/**
 * Add an instrument at the end of the board (board order is the order stocks were added,
 * which the Equal view keeps), unless it is already there or the board is full.
 */
export function addInstrumentToBoardOrder(
	instrumentIds: readonly InstrumentId[],
	instrumentId: InstrumentId,
	limit: number = GUEST_BOARD_INSTRUMENT_LIMIT
): { instrumentIds: InstrumentId[]; outcome: AddInstrumentOutcome } {
	if (instrumentIds.includes(instrumentId)) {
		return { instrumentIds: [...instrumentIds], outcome: 'already_on_board' };
	}
	if (instrumentIds.length >= limit)
		return { instrumentIds: [...instrumentIds], outcome: 'board_full' };
	return { instrumentIds: [...instrumentIds, instrumentId], outcome: 'added' };
}

/**
 * Put a removed instrument back where it was (undo). Same cap and duplicate rules as adding.
 */
export function restoreInstrumentToBoardOrder(
	instrumentIds: readonly InstrumentId[],
	instrumentId: InstrumentId,
	formerIndex: number,
	limit: number = GUEST_BOARD_INSTRUMENT_LIMIT
): { instrumentIds: InstrumentId[]; outcome: AddInstrumentOutcome } {
	const appended = addInstrumentToBoardOrder(instrumentIds, instrumentId, limit);
	if (appended.outcome !== 'added') return appended;
	const restored = [...instrumentIds];
	restored.splice(Math.min(Math.max(0, formerIndex), restored.length), 0, instrumentId);
	return { instrumentIds: restored, outcome: 'added' };
}

/**
 * The saved board order after the shown instruments changed: `shownInstrumentIds` in their
 * order, with each hidden instrument kept right after whatever preceded it in
 * `previousBoardOrder` and is still on the board (or first, if nothing is). Instruments that are
 * neither shown nor hidden are gone.
 */
export function mergeHiddenInstrumentsIntoBoardOrder(
	previousBoardOrder: readonly InstrumentId[],
	shownInstrumentIds: readonly InstrumentId[],
	hiddenInstrumentIds: readonly InstrumentId[]
): InstrumentId[] {
	const hidden = new Set(hiddenInstrumentIds);
	const boardOrder = [...shownInstrumentIds];
	previousBoardOrder.forEach((instrumentId, previousIndex) => {
		if (!hidden.has(instrumentId)) return;
		let insertAt = 0;
		for (let index = previousIndex - 1; index >= 0; index -= 1) {
			const predecessorAt = boardOrder.indexOf(previousBoardOrder[index] as InstrumentId);
			if (predecessorAt !== -1) {
				insertAt = predecessorAt + 1;
				break;
			}
		}
		boardOrder.splice(insertAt, 0, instrumentId);
	});
	return boardOrder;
}

/** Requested instruments that are missing from `profiles` (the API leaves unknown ones out). */
export function findMissingInstrumentIds(
	requestedInstrumentIds: readonly InstrumentId[],
	profiles: readonly { instrument_id: InstrumentId }[]
): InstrumentId[] {
	const answeredInstrumentIds = new Set(profiles.map((profile) => profile.instrument_id));
	return requestedInstrumentIds.filter((instrumentId) => !answeredInstrumentIds.has(instrumentId));
}

/** Split profiles into those to keep and those whose instrument is in `removedInstrumentIds`. */
export function partitionProfilesByRemoval<Profile extends { instrument_id: InstrumentId }>(
	profiles: readonly Profile[],
	removedInstrumentIds: readonly InstrumentId[]
): { kept: Profile[]; removed: Profile[] } {
	const removedSet = new Set(removedInstrumentIds);
	return {
		kept: profiles.filter((profile) => !removedSet.has(profile.instrument_id)),
		removed: profiles.filter((profile) => removedSet.has(profile.instrument_id))
	};
}
