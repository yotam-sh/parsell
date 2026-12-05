/**
 * The guest's board on the homepage (ADR 0007): the server's example board until the guest
 * changes it, then their own list, kept in this browser's `localStorage`. Saving to an account
 * arrives with sign-up in milestone M5.
 *
 * Instruments the server does not know (no profile, or unknown to the live stream) are hidden
 * for this visit, never deleted: an identifier can come back (a data-source fix, a vendor's
 * list catching up), and a guest must not lose their stocks to it. Only the guest removes a
 * stock from the saved board. Known stocks without a price are not hidden at all: the screen
 * keeps them as "No price" tiles (ADR 0008, amendment of 2026-12-05).
 */
import type { Board, BoardView, InstrumentId, InstrumentProfile } from '#lib/api/types.ts';
import {
	addInstrumentToBoardOrder,
	findMissingInstrumentIds,
	GUEST_BOARD_INSTRUMENT_LIMIT,
	GUEST_BOARD_STORAGE_KEY,
	mergeHiddenInstrumentsIntoBoardOrder,
	parseSavedGuestBoard,
	partitionProfilesByRemoval,
	restoreInstrumentToBoardOrder,
	serializeSavedGuestBoard,
	type AddInstrumentOutcome,
	type SavedGuestBoard
} from './guestBoardRules';

/** Where the board's contents come from; the real API in the app, fakes in tests. */
export interface GuestBoardDataSource {
	fetchExampleBoard: () => Promise<Board>;
	fetchInstrumentProfiles: (instrumentIds: readonly InstrumentId[]) => Promise<InstrumentProfile[]>;
}

/** The part of `Storage` the board uses; `null` when the browser offers no storage. */
export type GuestBoardStorage = Pick<Storage, 'getItem' | 'setItem'> | null;

export type GuestBoardLoadState = 'loading' | 'ready' | 'failed';

/** What {@link GuestBoardStore.removeInstrument} took off the board, for undo. */
export interface RemovedInstrument {
	profile: InstrumentProfile;
	formerIndex: number;
}

export const EXAMPLE_BOARD_FALLBACK_TITLE = 'Example board';
export const CUSTOMIZED_GUEST_BOARD_TITLE = 'Your board';

/** Reactive guest board: profiles in board order, the chosen view, and persistence. */
export class GuestBoardStore {
	readonly instrumentLimit = GUEST_BOARD_INSTRUMENT_LIMIT;
	profiles = $state.raw<InstrumentProfile[]>([]);
	view = $state<BoardView>('by_sector');
	/** `true` until the guest adds or removes a stock. */
	followsExampleBoard = $state(true);
	loadState = $state<GuestBoardLoadState>('loading');
	/** `false` when the browser refused to store the board (private mode, storage disabled). */
	persistenceWorks = $state(true);
	/**
	 * Instruments on the board that are not shown this visit because the server does not know
	 * them. They stay in the saved board, in place, and count toward the limit.
	 */
	hiddenInstrumentIds = $state.raw<InstrumentId[]>([]);
	#exampleBoardTitle = $state(EXAMPLE_BOARD_FALLBACK_TITLE);

	/** The instruments shown, in board order. */
	readonly instrumentIds: InstrumentId[] = $derived(
		this.profiles.map((profile) => profile.instrument_id)
	);
	/** Stocks on the board, shown or hidden: what the guest limit counts. */
	readonly instrumentCount: number = $derived(
		this.profiles.length + this.hiddenInstrumentIds.length
	);
	readonly isFull: boolean = $derived(this.instrumentCount >= GUEST_BOARD_INSTRUMENT_LIMIT);
	readonly title: string = $derived(
		this.followsExampleBoard ? this.#exampleBoardTitle : CUSTOMIZED_GUEST_BOARD_TITLE
	);

	#storage: GuestBoardStorage;
	#dataSource: GuestBoardDataSource;
	#savedBoard: SavedGuestBoard | null;
	/** Every instrument on the board in board order, shown or hidden: what is saved. */
	#boardOrder: InstrumentId[] = [];

	constructor(storage: GuestBoardStorage, dataSource: GuestBoardDataSource) {
		this.#storage = storage;
		this.#dataSource = dataSource;
		this.#savedBoard = parseSavedGuestBoard(this.#readStoredText());
		if (this.#savedBoard) {
			this.view = this.#savedBoard.view;
			this.followsExampleBoard = this.#savedBoard.instrumentIds === null;
		}
	}

	/**
	 * Instruments known before any request: the guest's saved list, or `null` when the board
	 * follows the example. Lets the page start watching live quotes while profiles load.
	 */
	get savedInstrumentIds(): InstrumentId[] | null {
		return this.#savedBoard?.instrumentIds ?? null;
	}

	/**
	 * Load the board's profiles. Saved instruments the server returns no profile for are hidden
	 * for this visit (not removed from the saved board) and returned so the page can tell the
	 * guest and offer to remove them.
	 */
	async load(): Promise<{ unavailableInstrumentIds: InstrumentId[] }> {
		this.loadState = 'loading';
		this.hiddenInstrumentIds = [];
		try {
			const savedInstrumentIds = this.savedInstrumentIds;
			if (savedInstrumentIds === null) {
				const exampleBoard = await this.#dataSource.fetchExampleBoard();
				this.#exampleBoardTitle = exampleBoard.title;
				this.profiles = exampleBoard.instruments;
				this.#boardOrder = [...this.instrumentIds];
				if (!this.#savedBoard) this.view = exampleBoard.view;
				this.loadState = 'ready';
				return { unavailableInstrumentIds: [] };
			}
			const profiles = await this.#dataSource.fetchInstrumentProfiles(savedInstrumentIds);
			const unavailableInstrumentIds = findMissingInstrumentIds(savedInstrumentIds, profiles);
			this.profiles = profiles;
			this.hiddenInstrumentIds = unavailableInstrumentIds;
			this.#boardOrder = [...savedInstrumentIds];
			this.loadState = 'ready';
			return { unavailableInstrumentIds };
		} catch (error) {
			this.loadState = 'failed';
			throw error;
		}
	}

	/** Add a stock at the end of the board, unless it is already there or the board is full. */
	addInstrument(profile: InstrumentProfile): AddInstrumentOutcome {
		// Adding a hidden stock again shows it again, at the end.
		const hiddenInstrumentIds = this.hiddenInstrumentIds.filter(
			(instrumentId) => instrumentId !== profile.instrument_id
		);
		const { outcome } = addInstrumentToBoardOrder(
			this.instrumentIds,
			profile.instrument_id,
			GUEST_BOARD_INSTRUMENT_LIMIT - hiddenInstrumentIds.length
		);
		if (outcome === 'added') {
			this.hiddenInstrumentIds = hiddenInstrumentIds;
			this.#replaceProfiles([...this.profiles, profile]);
		}
		return outcome;
	}

	/** Take a stock off the board; returns what was removed so it can be restored. */
	removeInstrument(instrumentId: InstrumentId): RemovedInstrument | null {
		const formerIndex = this.instrumentIds.indexOf(instrumentId);
		const profile = this.profiles[formerIndex];
		if (formerIndex === -1 || !profile) return null;
		this.#replaceProfiles(this.profiles.filter((_, index) => index !== formerIndex));
		return { profile, formerIndex };
	}

	/** Put a removed stock back in its former place (undo). */
	restoreInstrument(removed: RemovedInstrument): AddInstrumentOutcome {
		const { outcome } = restoreInstrumentToBoardOrder(
			this.instrumentIds,
			removed.profile.instrument_id,
			removed.formerIndex,
			GUEST_BOARD_INSTRUMENT_LIMIT - this.hiddenInstrumentIds.length
		);
		if (outcome !== 'added') return outcome;
		const restoredProfiles = [...this.profiles];
		restoredProfiles.splice(
			Math.min(removed.formerIndex, restoredProfiles.length),
			0,
			removed.profile
		);
		this.#replaceProfiles(restoredProfiles);
		return outcome;
	}

	/**
	 * Hide instruments the live stream reported as unknown, for this visit only: nothing is
	 * saved, so they are back on the next visit. Returns the profiles hidden now.
	 */
	hideUnavailableInstruments(instrumentIds: readonly InstrumentId[]): InstrumentProfile[] {
		const { kept, removed } = partitionProfilesByRemoval(this.profiles, instrumentIds);
		if (removed.length === 0) return [];
		this.hiddenInstrumentIds = [
			...this.hiddenInstrumentIds,
			...removed.map((profile) => profile.instrument_id)
		];
		// The board order still holds them, so later saves keep them in place.
		this.profiles = kept;
		return removed;
	}

	/** Remove hidden instruments from the saved board: only on the guest's explicit request. */
	removeHiddenInstruments(instrumentIds: readonly InstrumentId[]): void {
		const hiddenInstrumentIds = this.hiddenInstrumentIds.filter(
			(instrumentId) => !instrumentIds.includes(instrumentId)
		);
		if (hiddenInstrumentIds.length === this.hiddenInstrumentIds.length) return;
		this.hiddenInstrumentIds = hiddenInstrumentIds;
		this.#replaceProfiles(this.profiles);
	}

	/** Switch between By sector and Equal; the choice is saved (ADR 0008). */
	setView(view: BoardView): void {
		this.view = view;
		this.#persist();
	}

	/** Go back to the server's example board, keeping the chosen view. */
	async resetToExampleBoard(): Promise<void> {
		this.followsExampleBoard = true;
		this.#savedBoard = { instrumentIds: null, view: this.view };
		this.#persist();
		await this.load();
	}

	/** The guest changed the shown stocks: save the new order, hidden stocks kept in place. */
	#replaceProfiles(profiles: InstrumentProfile[]): void {
		this.profiles = profiles;
		this.#boardOrder = mergeHiddenInstrumentsIntoBoardOrder(
			this.#boardOrder,
			this.instrumentIds,
			this.hiddenInstrumentIds
		);
		this.followsExampleBoard = false;
		this.#persist();
	}

	#persist(): void {
		this.#savedBoard = {
			instrumentIds: this.followsExampleBoard ? null : [...this.#boardOrder],
			view: this.view
		};
		try {
			this.#storage?.setItem(GUEST_BOARD_STORAGE_KEY, serializeSavedGuestBoard(this.#savedBoard));
			this.persistenceWorks = this.#storage !== null;
		} catch {
			this.persistenceWorks = false;
		}
	}

	#readStoredText(): string | null {
		try {
			return this.#storage?.getItem(GUEST_BOARD_STORAGE_KEY) ?? null;
		} catch {
			this.persistenceWorks = false;
			return null;
		}
	}
}
