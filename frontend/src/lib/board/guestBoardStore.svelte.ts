/**
 * The guest's board on the homepage (ADR 0007): the server's example board until the guest
 * changes it, then their own list, kept in this browser's `localStorage`. Saving to an account
 * arrives with sign-up in milestone M5.
 */
import type { Board, BoardView, InstrumentId, InstrumentProfile } from '#lib/api/types.ts';
import {
	addInstrumentToBoardOrder,
	findMissingInstrumentIds,
	GUEST_BOARD_INSTRUMENT_LIMIT,
	GUEST_BOARD_STORAGE_KEY,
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
	#exampleBoardTitle = $state(EXAMPLE_BOARD_FALLBACK_TITLE);

	readonly instrumentIds: InstrumentId[] = $derived(
		this.profiles.map((profile) => profile.instrument_id)
	);
	readonly isFull: boolean = $derived(this.profiles.length >= GUEST_BOARD_INSTRUMENT_LIMIT);
	readonly title: string = $derived(
		this.followsExampleBoard ? this.#exampleBoardTitle : CUSTOMIZED_GUEST_BOARD_TITLE
	);

	#storage: GuestBoardStorage;
	#dataSource: GuestBoardDataSource;
	#savedBoard: SavedGuestBoard | null;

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
	 * Load the board's profiles. Instruments the server no longer knows are dropped (and the
	 * cleaned list saved), and returned so the page can tell the guest.
	 */
	async load(): Promise<{ unavailableInstrumentIds: InstrumentId[] }> {
		this.loadState = 'loading';
		try {
			const savedInstrumentIds = this.savedInstrumentIds;
			if (savedInstrumentIds === null) {
				const exampleBoard = await this.#dataSource.fetchExampleBoard();
				this.#exampleBoardTitle = exampleBoard.title;
				this.profiles = exampleBoard.instruments;
				if (!this.#savedBoard) this.view = exampleBoard.view;
				this.loadState = 'ready';
				return { unavailableInstrumentIds: [] };
			}
			const profiles = await this.#dataSource.fetchInstrumentProfiles(savedInstrumentIds);
			const unavailableInstrumentIds = findMissingInstrumentIds(savedInstrumentIds, profiles);
			this.profiles = profiles;
			if (unavailableInstrumentIds.length > 0) this.#persist();
			this.loadState = 'ready';
			return { unavailableInstrumentIds };
		} catch (error) {
			this.loadState = 'failed';
			throw error;
		}
	}

	/** Add a stock at the end of the board, unless it is already there or the board is full. */
	addInstrument(profile: InstrumentProfile): AddInstrumentOutcome {
		const { outcome } = addInstrumentToBoardOrder(this.instrumentIds, profile.instrument_id);
		if (outcome === 'added') this.#replaceProfiles([...this.profiles, profile]);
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
			removed.formerIndex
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
	 * Drop instruments the live stream reported as unknown. On the example board this only
	 * hides them for this visit; on the guest's own board the cleaned list is saved.
	 */
	removeUnavailableInstruments(instrumentIds: readonly InstrumentId[]): InstrumentProfile[] {
		const { kept, removed } = partitionProfilesByRemoval(this.profiles, instrumentIds);
		if (removed.length === 0) return [];
		this.profiles = kept;
		if (!this.followsExampleBoard) this.#persist();
		return removed;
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

	#replaceProfiles(profiles: InstrumentProfile[]): void {
		this.profiles = profiles;
		this.followsExampleBoard = false;
		this.#persist();
	}

	#persist(): void {
		this.#savedBoard = {
			instrumentIds: this.followsExampleBoard ? null : [...this.instrumentIds],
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
