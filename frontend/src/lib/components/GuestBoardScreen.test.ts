import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HealthStatus, InstrumentProfile, LiveServerMessage } from '#lib/api/types.ts';
import {
	APPLY_LIVE_MESSAGE_MEASURE,
	type GuestBoardScreenDependencies,
	type LiveQuoteStreamHandlers
} from '#lib/board/guestBoardScreenDependencies.ts';
import { GUEST_BOARD_STORAGE_KEY, parseSavedGuestBoard } from '#lib/board/guestBoardRules.ts';
import { buildProfile, buildQuote, matchOf } from '#lib/testing/fixtures.ts';
import GuestBoardScreen from './GuestBoardScreen.svelte';

const exampleProfiles = [
	buildProfile({ instrument_id: 'XNAS:AAPL', name: 'Apple Inc.' }),
	buildProfile({ instrument_id: 'XTAE:TEVA', name: 'Teva Pharmaceutical Industries' })
];
const nvidia = buildProfile({ instrument_id: 'XNAS:NVDA', name: 'NVIDIA Corporation' });

/** The screen wired to fakes: an in-memory API, storage and live stream. */
function createFakeDependencies(
	options: {
		savedInstrumentIds?: string[];
		catalogue?: InstrumentProfile[];
		fetchHealthStatus?: () => Promise<HealthStatus>;
	} = {}
) {
	const storedValues = new Map<string, string>();
	if (options.savedInstrumentIds) {
		storedValues.set(
			GUEST_BOARD_STORAGE_KEY,
			JSON.stringify({ instrumentIds: options.savedInstrumentIds, view: 'by_sector' })
		);
	}
	const everything = [...exampleProfiles, nvidia, ...(options.catalogue ?? [])];
	const watchedLists: string[][] = [];
	let liveHandlers: LiveQuoteStreamHandlers | null = null;
	const dependencies: GuestBoardScreenDependencies = {
		fetchHealthStatus: vi.fn(
			options.fetchHealthStatus ??
				(() =>
					Promise.resolve<HealthStatus>({ status: 'ok', version: 'test', data_mode: 'fixtures' }))
		),
		fetchExampleBoard: () =>
			Promise.resolve({ title: 'Example board', view: 'by_sector', instruments: exampleProfiles }),
		fetchInstrumentProfiles: vi.fn((instrumentIds: readonly string[]) =>
			Promise.resolve(everything.filter((profile) => instrumentIds.includes(profile.instrument_id)))
		),
		searchInstruments: (query: string) =>
			Promise.resolve(
				everything
					.filter((profile) => profile.ticker.toLowerCase().startsWith(query.toLowerCase()))
					.map(matchOf)
			),
		storage: {
			getItem: (key) => storedValues.get(key) ?? null,
			setItem: (key, value) => void storedValues.set(key, value)
		},
		openLiveQuoteStream: (handlers) => {
			liveHandlers = handlers;
			return {
				watchInstruments: (instrumentIds) => void watchedLists.push([...instrumentIds]),
				close: () => {}
			};
		}
	};
	return {
		dependencies,
		watchedLists,
		savedBoard: () => parseSavedGuestBoard(storedValues.get(GUEST_BOARD_STORAGE_KEY) ?? null),
		sendFromServer: (message: LiveServerMessage) => liveHandlers?.onServerMessage(message),
		reportConnectionState: (state: 'open' | 'reconnecting') =>
			liveHandlers?.onConnectionStateChange(state)
	};
}

describe('GuestBoardScreen', () => {
	it('shows the example board, watches its instruments, and flags sample data', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		expect(await screen.findByRole('heading', { name: 'Example board' })).toBeTruthy();
		expect(await screen.findByText('Sample data, not real prices.')).toBeTruthy();
		await waitFor(() => expect(fake.watchedLists.at(-1)).toEqual(['XNAS:AAPL', 'XTAE:TEVA']));
		expect(screen.getByText('2 of 25 stocks')).toBeTruthy();
		expect(screen.getByText('Changes are saved in this browser only.')).toBeTruthy();
	});

	it('adds a stock through the one search dialog: saved, watched, and the dialog closes', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });

		await fireEvent.click(screen.getByRole('button', { name: 'Add a stock' }));
		const searchField = screen.getByRole('combobox', { name: 'Ticker or company name' });
		await fireEvent.input(searchField, { target: { value: 'nvd' } });
		await screen.findByRole('option', { name: /NVDA/ });
		await fireEvent.keyDown(searchField, { key: 'Enter' });

		await waitFor(() =>
			expect(fake.savedBoard()?.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA'])
		);
		expect(fake.dependencies.fetchInstrumentProfiles).toHaveBeenCalledWith(['XNAS:NVDA']);
		await waitFor(() =>
			expect(fake.watchedLists.at(-1)).toEqual(['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA'])
		);
		expect(screen.getByRole('heading', { name: 'Your board' })).toBeTruthy();
		expect(screen.getByText('3 of 25 stocks')).toBeTruthy();
		expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(false);
	});

	it("names each market's session in the board heading once quotes arrive", async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		fake.sendFromServer({
			type: 'snapshot',
			quotes: [
				buildQuote({ instrument_id: 'XNAS:AAPL', session: 'post_market' }),
				buildQuote({ instrument_id: 'XTAE:TEVA', session: 'post_market' })
			],
			unpriced_instrument_ids: [],
			unknown_instrument_ids: []
		});
		const heading = screen.getByRole('region', { name: 'Example board' });
		await waitFor(() => expect(heading.textContent).toMatch(/: after hours/));
	});

	it('opens the add-stock palette with Control+K or Command+K anywhere, and closes it again', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		const palette = document.querySelector('dialog') as HTMLDialogElement;
		expect(
			screen.getByRole('button', { name: 'Add a stock' }).getAttribute('aria-keyshortcuts')
		).toBe('Control+K Meta+K');

		await fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
		expect(palette.open).toBe(true);
		const searchField = screen.getByRole('combobox', { name: 'Ticker or company name' });
		expect(document.activeElement).toBe(searchField);

		// The same shortcut closes it, even from the search field.
		await fireEvent.keyDown(searchField, { key: 'k', ctrlKey: true });
		expect(palette.open).toBe(false);

		await fireEvent.keyDown(document.body, { key: 'K', metaKey: true });
		expect(palette.open).toBe(true);
	});

	it('leaves Control+Shift+K and Control+Alt+K to the browser', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		await fireEvent.keyDown(document.body, { key: 'K', ctrlKey: true, shiftKey: true });
		await fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true, altKey: true });
		expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(false);
	});

	it('on a Mac opens the palette with Command+K only, leaving Control+K to text editing', async () => {
		const platformSpy = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
		try {
			const fake = createFakeDependencies();
			render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
			await screen.findByRole('heading', { name: 'Example board' });
			const palette = document.querySelector('dialog') as HTMLDialogElement;
			const addButton = screen.getByRole('button', { name: 'Add a stock' });
			expect(addButton.getAttribute('aria-keyshortcuts')).toBe('Meta+K');
			expect(addButton.textContent).toContain('⌘K');

			await fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
			expect(palette.open).toBe(false);
			await fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
			expect(palette.open).toBe(true);
		} finally {
			platformSpy.mockRestore();
		}
	});

	it('returns focus to the Add a stock button when the palette closes without adding', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		const addButton = screen.getByRole('button', { name: 'Add a stock' });
		addButton.focus();
		await fireEvent.click(addButton);
		expect(document.activeElement).toBe(
			screen.getByRole('combobox', { name: 'Ticker or company name' })
		);
		await fireEvent.click(screen.getByRole('button', { name: 'Close (Esc)' }));
		await waitFor(() => expect(document.activeElement).toBe(addButton));
	});

	it('tells a guest at the 25-stock limit why nothing more can be added', async () => {
		const catalogue = Array.from({ length: 25 }, (_, index) =>
			buildProfile({ instrument_id: `XNAS:S${index}` })
		);
		const fake = createFakeDependencies({
			savedInstrumentIds: catalogue.map((profile) => profile.instrument_id),
			catalogue
		});
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByText('25 of 25 stocks');
		await fireEvent.click(screen.getByRole('button', { name: 'Add a stock' }));
		expect(screen.queryByRole('combobox', { name: 'Ticker or company name' })).toBeNull();
		expect(
			screen.getByText(/Your board has 25 stocks, the most a guest board can hold\./)
		).toBeTruthy();
	});

	it('shows the sample-data banner from the quotes when the health check fails', async () => {
		const fake = createFakeDependencies({
			fetchHealthStatus: () => Promise.reject(new Error('offline'))
		});
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		expect(screen.queryByText('Sample data, not real prices.')).toBeNull();
		fake.sendFromServer({
			type: 'snapshot',
			quotes: [buildQuote({ instrument_id: 'XNAS:AAPL', source_provider: 'fixtures' })],
			unpriced_instrument_ids: [],
			unknown_instrument_ids: []
		});
		expect(await screen.findByText('Sample data, not real prices.')).toBeTruthy();
	});

	it('retries a failed health check, and checks again after a live reconnect', async () => {
		let healthCheckCount = 0;
		const fake = createFakeDependencies({
			fetchHealthStatus: () =>
				healthCheckCount++ === 0
					? Promise.reject(new Error('offline'))
					: Promise.resolve<HealthStatus>({ status: 'ok', version: 'test', data_mode: 'fixtures' })
		});
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		// The first retry waits at most 500 ms.
		expect(
			await screen.findByText('Sample data, not real prices.', undefined, { timeout: 2000 })
		).toBeTruthy();
		expect(fake.dependencies.fetchHealthStatus).toHaveBeenCalledTimes(2);

		fake.reportConnectionState('reconnecting');
		fake.reportConnectionState('open');
		expect(fake.dependencies.fetchHealthStatus).toHaveBeenCalledTimes(3);
	});

	it('keeps only the latest live-message measure in the performance timeline', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		for (let message = 0; message < 5; message += 1) {
			fake.sendFromServer({ type: 'updates', quotes: [buildQuote({ last_price: 100 + message })] });
		}
		expect(performance.getEntriesByName(APPLY_LIVE_MESSAGE_MEASURE)).toHaveLength(1);
	});

	it('hides instruments the live stream does not know, saving nothing until the guest removes them', async () => {
		const fake = createFakeDependencies({ savedInstrumentIds: ['XNAS:AAPL', 'XTAE:TEVA'] });
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Your board' });
		fake.sendFromServer({
			type: 'snapshot',
			quotes: [buildQuote({ instrument_id: 'XNAS:AAPL' })],
			unpriced_instrument_ids: [],
			unknown_instrument_ids: ['XTAE:TEVA']
		});
		const hiddenMessage =
			'Parsell no longer recognizes TEVA (it may have been delisted or renamed). It is hidden for this visit and stays on your board.';
		expect(await screen.findByText(hiddenMessage)).toBeTruthy();
		await waitFor(() => expect(fake.watchedLists.at(-1)).toEqual(['XNAS:AAPL']));
		expect(screen.getByText('2 of 25 stocks, 1 hidden for now')).toBeTruthy();
		expect(fake.savedBoard()?.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);

		await fireEvent.click(screen.getByRole('button', { name: 'Remove from board' }));
		expect(fake.savedBoard()?.instrumentIds).toEqual(['XNAS:AAPL']);
		expect(screen.queryByText(hiddenMessage)).toBeNull();
		expect(
			await screen.findByText('Removed TEVA from your board.', { selector: '.notice span' })
		).toBeTruthy();
		await waitFor(() =>
			expect(screen.getByRole('status').textContent).toBe('Removed TEVA from your board.')
		);
	});

	describe('with tiles laid out', () => {
		// jsdom has no layout: give the board area a size so the views render tiles.
		afterEach(() => vi.restoreAllMocks());

		it('keeps unpriced stocks as "No price" tiles while hiding unknown ones', async () => {
			vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
			vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
			const fake = createFakeDependencies({
				savedInstrumentIds: ['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA']
			});
			render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
			await screen.findByRole('button', { name: /^AAPL,/ });
			fake.sendFromServer({
				type: 'snapshot',
				quotes: [buildQuote({ instrument_id: 'XNAS:AAPL' })],
				unpriced_instrument_ids: ['XTAE:TEVA'],
				unknown_instrument_ids: ['XNAS:NVDA']
			});

			// The unknown one is hidden for this visit, with the notice; the unpriced one stays.
			expect(await screen.findByText(/^Parsell no longer recognizes NVDA/)).toBeTruthy();
			await waitFor(() => expect(fake.watchedLists.at(-1)).toEqual(['XNAS:AAPL', 'XTAE:TEVA']));
			expect(screen.queryByRole('button', { name: /^NVDA,/ })).toBeNull();
			expect(
				screen.getByRole('button', {
					name: 'TEVA, Teva Pharmaceutical Industries, no price right now.'
				})
			).toBeTruthy();
			expect(screen.getByText('3 of 25 stocks, 1 hidden for now')).toBeTruthy();
			expect(screen.getByText('No Tel Aviv prices right now: TEVA.')).toBeTruthy();
			expect(fake.savedBoard()?.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA', 'XNAS:NVDA']);

			// A later update with a price turns the gray tile into an ordinary one.
			fake.sendFromServer({
				type: 'updates',
				quotes: [buildQuote({ instrument_id: 'XTAE:TEVA', change_percent: -1.35 })]
			});
			expect(
				await screen.findByRole('button', {
					name: /^TEVA, Teva Pharmaceutical Industries, down 1\.35 percent/
				})
			).toBeTruthy();
			expect(screen.queryByText('No Tel Aviv prices right now: TEVA.')).toBeNull();
		});

		it('puts a deleted tile back with Control+Z, announced in the live region', async () => {
			vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
			vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
			const fake = createFakeDependencies({ savedInstrumentIds: ['XNAS:AAPL', 'XTAE:TEVA'] });
			render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
			const appleTile = await screen.findByRole('button', { name: /^AAPL, Apple Inc\./ });

			appleTile.focus();
			await fireEvent.keyDown(appleTile, { key: 'Delete' });
			expect(await screen.findByText('Removed AAPL from your board.')).toBeTruthy();
			expect(fake.savedBoard()?.instrumentIds).toEqual(['XTAE:TEVA']);
			await waitFor(() =>
				expect(screen.getByRole('status').textContent).toBe(
					'Removed AAPL from your board. Press Control+Z to undo.'
				)
			);
			// Focus stays on the board, on the tile that took the removed one's place.
			await waitFor(() =>
				expect(document.activeElement?.getAttribute('data-instrument-id')).toBe('XTAE:TEVA')
			);

			await fireEvent.keyDown(document.activeElement as Element, { key: 'z', ctrlKey: true });
			expect(fake.savedBoard()?.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);
			expect(screen.queryByText('Removed AAPL from your board.')).toBeNull();
			await waitFor(() =>
				expect(document.activeElement?.getAttribute('data-instrument-id')).toBe('XNAS:AAPL')
			);
		});

		it('puts a deleted tile back with the Undo button', async () => {
			vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
			vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
			const fake = createFakeDependencies({ savedInstrumentIds: ['XNAS:AAPL', 'XTAE:TEVA'] });
			render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
			const tevaTile = await screen.findByRole('button', { name: /^TEVA,/ });
			await fireEvent.keyDown(tevaTile, { key: 'Backspace' });
			await fireEvent.click(await screen.findByRole('button', { name: /^Undo/ }));
			expect(fake.savedBoard()?.instrumentIds).toEqual(['XNAS:AAPL', 'XTAE:TEVA']);
		});

		it('opens the palette with Control+K on a tile and returns focus to that tile on Escape', async () => {
			vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
			vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
			const fake = createFakeDependencies({ savedInstrumentIds: ['XNAS:AAPL', 'XTAE:TEVA'] });
			render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
			const appleTile = await screen.findByRole('button', { name: /^AAPL,/ });
			appleTile.focus();

			await fireEvent.keyDown(appleTile, { key: 'k', ctrlKey: true });
			const searchField = screen.getByRole('combobox', { name: 'Ticker or company name' });
			expect(document.activeElement).toBe(searchField);

			await fireEvent.keyDown(searchField, { key: 'Escape' });
			expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(false);
			await waitFor(() => expect(document.activeElement).toBe(appleTile));
		});

		it('leaves Control+Z alone in the search field', async () => {
			vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
			vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
			const fake = createFakeDependencies({ savedInstrumentIds: ['XNAS:AAPL', 'XTAE:TEVA'] });
			render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
			await fireEvent.keyDown(await screen.findByRole('button', { name: /^AAPL,/ }), {
				key: 'Delete'
			});
			await fireEvent.click(screen.getByRole('button', { name: 'Add a stock' }));
			const searchField = screen.getByRole('combobox', { name: 'Ticker or company name' });
			await fireEvent.keyDown(searchField, { key: 'z', ctrlKey: true });
			expect(fake.savedBoard()?.instrumentIds).toEqual(['XTAE:TEVA']);
		});
	});
});
