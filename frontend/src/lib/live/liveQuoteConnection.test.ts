import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveServerMessage } from '#lib/api/types.ts';
import {
	buildLiveQuotesUrl,
	computeReconnectDelayMilliseconds,
	INITIAL_RECONNECT_DELAY_MILLISECONDS,
	LiveQuoteConnection,
	MAXIMUM_RECONNECT_DELAY_MILLISECONDS,
	type LiveConnectionState
} from './liveQuoteConnection';

/** A WebSocket stand-in the test opens, feeds and closes by hand. */
class FakeWebSocket extends EventTarget {
	readyState: number = WebSocket.CONNECTING;
	sentTexts: string[] = [];

	constructor(readonly url: string) {
		super();
	}

	send(text: string) {
		this.sentTexts.push(text);
	}

	close() {
		this.readyState = WebSocket.CLOSED;
	}

	simulateOpen() {
		this.readyState = WebSocket.OPEN;
		this.dispatchEvent(new Event('open'));
	}

	simulateServerText(text: string) {
		this.dispatchEvent(new MessageEvent('message', { data: text }));
	}

	simulateDrop() {
		this.readyState = WebSocket.CLOSED;
		this.dispatchEvent(new Event('close'));
	}
}

function openTestConnection() {
	const sockets: FakeWebSocket[] = [];
	const messages: LiveServerMessage[] = [];
	const states: LiveConnectionState[] = [];
	const connection = new LiveQuoteConnection({
		url: 'ws://parsell.test/api/live',
		onServerMessage: (message) => messages.push(message),
		onConnectionStateChange: (state) => states.push(state),
		createWebSocket: (url) => {
			const socket = new FakeWebSocket(url);
			sockets.push(socket);
			return socket as unknown as WebSocket;
		},
		random: () => 1
	});
	const latestSocket = () => sockets[sockets.length - 1] as FakeWebSocket;
	const watchesSentOn = (socket: FakeWebSocket) =>
		socket.sentTexts.map(
			(text) => (JSON.parse(text) as { instrument_ids: string[] }).instrument_ids
		);
	return { connection, sockets, messages, states, latestSocket, watchesSentOn };
}

describe('computeReconnectDelayMilliseconds', () => {
	it('doubles from the initial delay up to the maximum, with jitter of up to half', () => {
		expect(computeReconnectDelayMilliseconds(0, 1)).toBe(INITIAL_RECONNECT_DELAY_MILLISECONDS);
		expect(computeReconnectDelayMilliseconds(1, 1)).toBe(INITIAL_RECONNECT_DELAY_MILLISECONDS * 2);
		expect(computeReconnectDelayMilliseconds(20, 1)).toBe(MAXIMUM_RECONNECT_DELAY_MILLISECONDS);
		expect(computeReconnectDelayMilliseconds(0, 0)).toBe(INITIAL_RECONNECT_DELAY_MILLISECONDS / 2);
	});
});

describe('buildLiveQuotesUrl', () => {
	it('uses the page origin, with wss on https', () => {
		expect(buildLiveQuotesUrl({ protocol: 'https:', host: 'parsell.example' })).toBe(
			'wss://parsell.example/api/live'
		);
		expect(buildLiveQuotesUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe(
			'ws://localhost:5173/api/live'
		);
	});
});

describe('LiveQuoteConnection', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('sends the watch list once the socket opens, and again whenever it changes', () => {
		const { connection, latestSocket, watchesSentOn } = openTestConnection();
		connection.watchInstruments(['XNAS:AAPL']);
		expect(latestSocket().sentTexts).toEqual([]);
		latestSocket().simulateOpen();
		connection.watchInstruments(['XNAS:AAPL']); // unchanged: not resent
		connection.watchInstruments(['XNAS:AAPL', 'XTAE:TEVA']);
		expect(watchesSentOn(latestSocket())).toEqual([['XNAS:AAPL'], ['XNAS:AAPL', 'XTAE:TEVA']]);
		expect(JSON.parse(latestSocket().sentTexts[0] ?? '')).toEqual({
			type: 'watch',
			instrument_ids: ['XNAS:AAPL']
		});
	});

	it('delivers parsed server messages and ignores unusable frames', () => {
		const { latestSocket, messages } = openTestConnection();
		latestSocket().simulateOpen();
		latestSocket().simulateServerText('{"type":"updates","quotes":[]}');
		latestSocket().simulateServerText('garbage');
		expect(messages).toEqual([{ type: 'updates', quotes: [] }]);
	});

	it('reconnects with backoff after a drop and resends the current watch', () => {
		const { connection, sockets, states, latestSocket, watchesSentOn } = openTestConnection();
		latestSocket().simulateOpen();
		connection.watchInstruments(['XNAS:AAPL']);
		latestSocket().simulateDrop();
		expect(states).toEqual(['connecting', 'open', 'reconnecting']);
		vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MILLISECONDS - 1);
		expect(sockets).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(sockets).toHaveLength(2);
		latestSocket().simulateDrop(); // failed attempt: the next wait doubles
		vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MILLISECONDS * 2);
		expect(sockets).toHaveLength(3);
		latestSocket().simulateOpen();
		expect(watchesSentOn(latestSocket())).toEqual([['XNAS:AAPL']]);
		expect(states.at(-1)).toBe('open');
	});

	it('keeps backing off while the server accepts sockets but fails before a snapshot', () => {
		const { sockets, latestSocket } = openTestConnection();
		const waitsBeforeEachReconnect: number[] = [];
		for (let failure = 0; failure < 4; failure += 1) {
			latestSocket().simulateOpen();
			latestSocket().simulateDrop(); // accepted, then closed with 1011: no snapshot
			const socketCount = sockets.length;
			let waited = 0;
			while (sockets.length === socketCount) {
				vi.advanceTimersByTime(50);
				waited += 50;
			}
			waitsBeforeEachReconnect.push(waited);
		}
		expect(waitsBeforeEachReconnect).toEqual([
			INITIAL_RECONNECT_DELAY_MILLISECONDS,
			INITIAL_RECONNECT_DELAY_MILLISECONDS * 2,
			INITIAL_RECONNECT_DELAY_MILLISECONDS * 4,
			INITIAL_RECONNECT_DELAY_MILLISECONDS * 8
		]);
	});

	it('resets the backoff once a connection delivers its first snapshot', () => {
		const { sockets, latestSocket } = openTestConnection();
		latestSocket().simulateOpen();
		latestSocket().simulateDrop();
		vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MILLISECONDS);
		latestSocket().simulateOpen();
		latestSocket().simulateDrop();
		vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MILLISECONDS * 2);
		expect(sockets).toHaveLength(3);
		latestSocket().simulateOpen();
		latestSocket().simulateServerText(
			'{"type":"snapshot","quotes":[],"unpriced_instrument_ids":[],"unknown_instrument_ids":[]}'
		);
		latestSocket().simulateDrop();
		vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MILLISECONDS);
		expect(sockets).toHaveLength(4);
	});

	it('stops for good when the page closes it', () => {
		const { connection, sockets, states, latestSocket } = openTestConnection();
		latestSocket().simulateOpen();
		connection.close();
		latestSocket().simulateDrop();
		vi.advanceTimersByTime(MAXIMUM_RECONNECT_DELAY_MILLISECONDS * 2);
		expect(sockets).toHaveLength(1);
		expect(states.at(-1)).toBe('closed');
	});
});
