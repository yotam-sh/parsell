/**
 * The page's one WebSocket to `/api/live` (ADR 0005). It keeps the latest watch list and sends
 * it whenever the list changes and after every (re)connection, because the server forgets the
 * watch set when a connection drops (docs/api/contract.md). Reconnection uses exponential
 * backoff with jitter, so many pages recovering from a server restart do not reconnect in
 * lockstep. The backoff resets only once a connection delivers its first snapshot: a server
 * that accepts sockets and then fails (closing with 1011) keeps backing off instead of being
 * hit every half second, each time fetching quotes from the providers.
 */
import type { InstrumentId, LiveServerMessage, WatchInstrumentsMessage } from '#lib/api/types.ts';
import { parseLiveServerMessage } from './reduceLiveServerMessage';

/** First wait before reconnecting after a drop. */
export const INITIAL_RECONNECT_DELAY_MILLISECONDS = 500;
/** Longest wait between reconnection attempts. */
export const MAXIMUM_RECONNECT_DELAY_MILLISECONDS = 15_000;

/** `connecting` before the first open; `reconnecting` after a drop, while prices are paused. */
export type LiveConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

/**
 * Delay before reconnection attempt number `attempt` (0 for the first): doubling from the
 * initial delay up to the maximum, then scaled by a random factor between 0.5 and 1.
 */
export function computeReconnectDelayMilliseconds(attempt: number, randomFraction: number): number {
	const exponentialDelay = Math.min(
		MAXIMUM_RECONNECT_DELAY_MILLISECONDS,
		INITIAL_RECONNECT_DELAY_MILLISECONDS * 2 ** attempt
	);
	return exponentialDelay * (0.5 + 0.5 * randomFraction);
}

/** The `/api/live` URL on the page's own origin. */
export function buildLiveQuotesUrl(pageLocation: Pick<Location, 'protocol' | 'host'>): string {
	const socketProtocol = pageLocation.protocol === 'https:' ? 'wss:' : 'ws:';
	return `${socketProtocol}//${pageLocation.host}/api/live`;
}

export interface LiveQuoteConnectionOptions {
	url: string;
	onServerMessage: (message: LiveServerMessage) => void;
	onConnectionStateChange: (state: LiveConnectionState) => void;
	/** Replaceable in tests. */
	createWebSocket?: (url: string) => WebSocket;
	random?: () => number;
}

/** One page's live quote stream; call {@link LiveQuoteConnection.close} when the page goes away. */
export class LiveQuoteConnection {
	#options: LiveQuoteConnectionOptions;
	#socket: WebSocket | null = null;
	#watchedInstrumentIds: readonly InstrumentId[] = [];
	#lastSentWatchKey: string | null = null;
	#reconnectAttempt = 0;
	#reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	#closedByPage = false;

	constructor(options: LiveQuoteConnectionOptions) {
		this.#options = options;
		this.#open('connecting');
	}

	/**
	 * Watch exactly these instruments: the complete list the page shows, in board order.
	 * Sends at once when connected; otherwise the list is sent as soon as the socket opens.
	 */
	watchInstruments(instrumentIds: readonly InstrumentId[]): void {
		this.#watchedInstrumentIds = [...instrumentIds];
		this.#sendWatchIfChanged();
	}

	/** Close for good: no reconnection. */
	close(): void {
		this.#closedByPage = true;
		if (this.#reconnectTimer !== null) clearTimeout(this.#reconnectTimer);
		this.#socket?.close(1000, 'page closed');
		this.#socket = null;
		this.#options.onConnectionStateChange('closed');
	}

	#open(state: LiveConnectionState): void {
		this.#options.onConnectionStateChange(state);
		const createWebSocket = this.#options.createWebSocket ?? ((url: string) => new WebSocket(url));
		const socket = createWebSocket(this.#options.url);
		this.#socket = socket;
		this.#lastSentWatchKey = null;
		socket.addEventListener('open', () => {
			if (socket !== this.#socket) return;
			this.#options.onConnectionStateChange('open');
			this.#sendWatchIfChanged();
		});
		socket.addEventListener('message', (event: MessageEvent) => {
			if (socket !== this.#socket || typeof event.data !== 'string') return;
			const message = parseLiveServerMessage(event.data);
			if (!message) return;
			// A snapshot proves the server works end to end, not just that it accepts sockets.
			if (message.type === 'snapshot') this.#reconnectAttempt = 0;
			this.#options.onServerMessage(message);
		});
		socket.addEventListener('close', () => {
			if (socket !== this.#socket || this.#closedByPage) return;
			this.#scheduleReconnect();
		});
		// An error is always followed by a close event, which schedules the reconnection.
	}

	#scheduleReconnect(): void {
		this.#socket = null;
		this.#options.onConnectionStateChange('reconnecting');
		const delay = computeReconnectDelayMilliseconds(
			this.#reconnectAttempt,
			(this.#options.random ?? Math.random)()
		);
		this.#reconnectAttempt += 1;
		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = null;
			if (!this.#closedByPage) this.#open('reconnecting');
		}, delay);
	}

	#sendWatchIfChanged(): void {
		const socket = this.#socket;
		if (!socket || socket.readyState !== WebSocket.OPEN) return;
		const watchKey = this.#watchedInstrumentIds.join(',');
		if (watchKey === this.#lastSentWatchKey) return;
		const message: WatchInstrumentsMessage = {
			type: 'watch',
			instrument_ids: [...this.#watchedInstrumentIds]
		};
		socket.send(JSON.stringify(message));
		this.#lastSentWatchKey = watchKey;
	}
}
