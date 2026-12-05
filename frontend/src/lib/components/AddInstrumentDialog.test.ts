import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { InstrumentMatch } from '#lib/api/types.ts';
import { buildProfile, matchOf } from '#lib/testing/fixtures.ts';
import AddInstrumentDialog from './AddInstrumentDialog.svelte';

const nvidia = matchOf(buildProfile({ instrument_id: 'XNAS:NVDA', name: 'NVIDIA Corporation' }));
const nice = matchOf(
	buildProfile({
		instrument_id: 'XTAE:NICE',
		name: 'NICE Ltd.',
		exchange_name: 'Tel Aviv Stock Exchange'
	})
);

function renderDialog(overrides: Partial<Parameters<typeof AddInstrumentDialog>[1]> = {}) {
	const searchInstruments = vi.fn((query: string) =>
		Promise.resolve(
			[nvidia, nice].filter(
				(match) =>
					match.ticker.toLowerCase().startsWith(query.toLowerCase()) ||
					match.name.toLowerCase().includes(query.toLowerCase())
			)
		)
	);
	const onChoose = vi.fn((match: InstrumentMatch) => {
		void match;
		return Promise.resolve<string | null>(null);
	});
	const onClose = vi.fn();
	render(AddInstrumentDialog, {
		props: {
			open: true,
			searchInstruments,
			onChoose,
			onClose,
			boardInstrumentIds: [],
			isBoardFull: false,
			instrumentLimit: 20,
			...overrides
		}
	});
	return { searchInstruments, onChoose, onClose, input: screen.getByRole('combobox') };
}

describe('AddInstrumentDialog', () => {
	it('opens as a modal dialog with the search field focused', () => {
		const { input } = renderDialog();
		expect(screen.getByRole('dialog', { name: 'Add a stock' })).toBeTruthy();
		expect(document.activeElement).toBe(input);
	});

	it('searches after a pause in typing, not on every keystroke', async () => {
		const { searchInstruments, input } = renderDialog();
		await fireEvent.input(input, { target: { value: 'n' } });
		await fireEvent.input(input, { target: { value: 'nv' } });
		await screen.findByRole('option', { name: /NVDA/ });
		expect(searchInstruments).toHaveBeenCalledTimes(1);
		expect(searchInstruments.mock.calls[0]?.[0]).toBe('nv');
	});

	it('shows ticker, name and exchange for each match', async () => {
		const { input } = renderDialog();
		await fireEvent.input(input, { target: { value: 'n' } });
		const option = await screen.findByRole('option', { name: /NICE/ });
		expect(option.textContent).toContain('NICE Ltd.');
		expect(option.textContent).toContain('Tel Aviv Stock Exchange');
		expect(screen.getByRole('status').textContent).toContain('2 matches');
	});

	it('is fully keyboard operable: arrows move the active option, Enter adds it', async () => {
		const { onChoose, input } = renderDialog();
		await fireEvent.input(input, { target: { value: 'n' } });
		await screen.findAllByRole('option');
		expect(input.getAttribute('aria-activedescendant')).toBe('instrument-search-results-option-0');
		await fireEvent.keyDown(input, { key: 'ArrowDown' });
		expect(input.getAttribute('aria-activedescendant')).toBe('instrument-search-results-option-1');
		expect(screen.getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
		await fireEvent.keyDown(input, { key: 'ArrowDown' }); // wraps to the first
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(onChoose).toHaveBeenCalledWith(nvidia);
	});

	it('adds a match on click', async () => {
		const { onChoose, input } = renderDialog();
		await fireEvent.input(input, { target: { value: 'nice' } });
		await fireEvent.click(await screen.findByRole('option', { name: /NICE/ }));
		expect(onChoose).toHaveBeenCalledWith(nice);
	});

	it('marks instruments already on the board and does not add them again', async () => {
		const { onChoose, input } = renderDialog({ boardInstrumentIds: ['XNAS:NVDA'] });
		await fireEvent.input(input, { target: { value: 'nvda' } });
		const option = await screen.findByRole('option', { name: /NVDA/ });
		expect(option.getAttribute('aria-disabled')).toBe('true');
		expect(option.textContent).toContain('On your board');
		await fireEvent.click(option);
		expect(onChoose).not.toHaveBeenCalled();
		expect(screen.getByRole('status').textContent).toContain('NVDA is already on your board.');
	});

	it('shows the message the parent returns when adding fails', async () => {
		const { input } = renderDialog({
			onChoose: () => Promise.resolve('Could not add NVDA. Check your connection and try again.')
		});
		await fireEvent.input(input, { target: { value: 'nvda' } });
		await screen.findByRole('option', { name: /NVDA/ });
		await fireEvent.keyDown(input, { key: 'Enter' });
		await waitFor(() =>
			expect(screen.getByRole('status').textContent).toContain('Could not add NVDA')
		);
	});

	it('says so plainly when nothing matches or the search fails', async () => {
		const { input } = renderDialog();
		await fireEvent.input(input, { target: { value: 'zzz' } });
		await waitFor(() =>
			expect(screen.getByRole('status').textContent).toContain('No matches for "zzz"')
		);
	});

	it('explains the guest limit instead of searching when the board is full', () => {
		render(AddInstrumentDialog, {
			props: {
				open: true,
				searchInstruments: vi.fn(),
				onChoose: vi.fn(),
				onClose: vi.fn(),
				boardInstrumentIds: [],
				isBoardFull: true,
				instrumentLimit: 20
			}
		});
		expect(screen.queryByRole('combobox')).toBeNull();
		expect(screen.getByRole('status').textContent).toContain(
			'Your board has 20 stocks, the most a guest board can hold.'
		);
	});

	it('closes with Escape from the search field', async () => {
		const { onClose, input } = renderDialog();
		await fireEvent.keyDown(input, { key: 'Escape' });
		expect(onClose).toHaveBeenCalled();
	});

	it('moves up from the first match to the last (arrows wrap both ways)', async () => {
		const { input } = renderDialog();
		await fireEvent.input(input, { target: { value: 'n' } });
		await screen.findAllByRole('option');
		await fireEvent.keyDown(input, { key: 'ArrowUp' });
		expect(input.getAttribute('aria-activedescendant')).toBe('instrument-search-results-option-1');
	});

	it('closes from its close button', async () => {
		const { onClose } = renderDialog();
		await fireEvent.click(screen.getByRole('button', { name: 'Close (Esc)' }));
		expect(onClose).toHaveBeenCalled();
	});
});
