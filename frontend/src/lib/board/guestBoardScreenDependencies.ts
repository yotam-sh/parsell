/**
 * What the guest board screen needs from the outside world, and the real browser versions.
 * Tests pass fakes, so the add-stock flow runs without a server or a socket.
 */
import {
	fetchExampleBoard,
	fetchHealthStatus,
	fetchInstrumentProfiles,
	searchInstruments
} from '#lib/api/parsellApiClient.ts';
import type {
	Board,
	HealthStatus,
	InstrumentId,
	InstrumentMatch,
	InstrumentProfile,
	LiveServerMessage
} from '#lib/api/types.ts';
import {
	buildLiveQuotesUrl,
	LiveQuoteConnection,
	type LiveConnectionState
} from '#lib/live/liveQuoteConnection.ts';

/** The live stream as the screen uses it. */
export interface LiveQuoteStream {
	watchInstruments: (instrumentIds: readonly InstrumentId[]) => void;
	close: () => void;
}

export interface LiveQuoteStreamHandlers {
	onServerMessage: (message: LiveServerMessage) => void;
	onConnectionStateChange: (state: LiveConnectionState) => void;
}

/** Everything the screen needs from the outside world. */
export interface GuestBoardScreenDependencies {
	fetchHealthStatus: () => Promise<HealthStatus>;
	fetchExampleBoard: () => Promise<Board>;
	fetchInstrumentProfiles: (instrumentIds: readonly InstrumentId[]) => Promise<InstrumentProfile[]>;
	searchInstruments: (query: string, signal: AbortSignal) => Promise<InstrumentMatch[]>;
	storage: Pick<Storage, 'getItem' | 'setItem'> | null;
	openLiveQuoteStream: (handlers: LiveQuoteStreamHandlers) => LiveQuoteStream;
}

/** User Timing names the performance measurements read (frontend/README.md). */
export const TREEMAP_VISIBLE_MARK = 'parsell:treemap-visible';
export const APPLY_LIVE_MESSAGE_MEASURE = 'parsell:apply-live-message';

/** `localStorage`, or `null` where the browser refuses access (some privacy modes). */
function findLocalStorage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

/** The real dependencies: Parsell's own API and its `/api/live` WebSocket. */
export function createBrowserDependencies(): GuestBoardScreenDependencies {
	return {
		fetchHealthStatus: () => fetchHealthStatus(),
		fetchExampleBoard: () => fetchExampleBoard(),
		fetchInstrumentProfiles: (instrumentIds) => fetchInstrumentProfiles(instrumentIds),
		searchInstruments: (query, signal) => searchInstruments(query, signal),
		storage: findLocalStorage(),
		openLiveQuoteStream: (handlers) =>
			new LiveQuoteConnection({ url: buildLiveQuotesUrl(window.location), ...handlers })
	};
}
