import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { InstrumentProfile, LiveServerMessage } from '#lib/api/types.ts';
import type {
	GuestBoardScreenDependencies,
	LiveQuoteStreamHandlers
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
	options: { savedInstrumentIds?: string[]; catalogue?: InstrumentProfile[] } = {}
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
		fetchHealthStatus: () =>
			Promise.resolve({ status: 'ok', version: 'test', data_mode: 'fixtures' }),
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
		sendFromServer: (message: LiveServerMessage) => liveHandlers?.onServerMessage(message)
	};
}

describe('GuestBoardScreen', () => {
	it('shows the example board, watches its instruments, and flags sample data', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		expect(await screen.findByRole('heading', { name: 'Example board' })).toBeTruthy();
		expect(await screen.findByText('Sample data, not real prices.')).toBeTruthy();
		await waitFor(() => expect(fake.watchedLists.at(-1)).toEqual(['XNAS:AAPL', 'XTAE:TEVA']));
		expect(screen.getByText('2 of 20 stocks')).toBeTruthy();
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
		expect(screen.getByText('3 of 20 stocks')).toBeTruthy();
		expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(false);
	});

	it('tells a guest at the 20-stock limit why nothing more can be added', async () => {
		const catalogue = Array.from({ length: 20 }, (_, index) =>
			buildProfile({ instrument_id: `XNAS:S${index}` })
		);
		const fake = createFakeDependencies({
			savedInstrumentIds: catalogue.map((profile) => profile.instrument_id),
			catalogue
		});
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByText('20 of 20 stocks');
		await fireEvent.click(screen.getByRole('button', { name: 'Add a stock' }));
		expect(screen.queryByRole('combobox', { name: 'Ticker or company name' })).toBeNull();
		expect(
			screen.getByText(/Your board has 20 stocks, the most a guest board can hold\./)
		).toBeTruthy();
	});

	it('removes instruments the live stream does not know, with a notice', async () => {
		const fake = createFakeDependencies();
		render(GuestBoardScreen, { props: { dependencies: fake.dependencies } });
		await screen.findByRole('heading', { name: 'Example board' });
		fake.sendFromServer({
			type: 'snapshot',
			quotes: [buildQuote({ instrument_id: 'XNAS:AAPL' })],
			unknown_instrument_ids: ['XTAE:TEVA']
		});
		expect(
			await screen.findByText('No prices are available for TEVA, so it was removed from the board.')
		).toBeTruthy();
		await waitFor(() => expect(fake.watchedLists.at(-1)).toEqual(['XNAS:AAPL']));
	});
});
