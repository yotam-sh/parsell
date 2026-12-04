import { describe, expect, it } from 'vitest';
import { fitSectorHeader } from './fitSectorHeader.ts';

describe('fitSectorHeader', () => {
	it('shows the full name and the change in a wide group', () => {
		expect(
			fitSectorHeader({
				width: 560,
				name: 'Information Technology',
				changeTextLength: 7,
				fontPx: 13
			})
		).toEqual({ label: 'Information Technology', showChange: true });
	});

	it('shortens a long name before giving up the change', () => {
		expect(
			fitSectorHeader({
				width: 200,
				name: 'Communication Services',
				changeTextLength: 6,
				fontPx: 13
			})
		).toEqual({ label: 'Communication', showChange: true });
	});

	it('keeps a short name whole beside its change', () => {
		expect(
			fitSectorHeader({ width: 120, name: 'Energy', changeTextLength: 6, fontPx: 13 })
		).toEqual({ label: 'Energy', showChange: true });
	});

	it('drops the change rather than squeeze the name to a letter', () => {
		expect(
			fitSectorHeader({ width: 70, name: 'Financials', changeTextLength: 7, fontPx: 13 })
		).toEqual({ label: 'Financials', showChange: false });
		expect(
			fitSectorHeader({ width: 85, name: 'Health Care', changeTextLength: 7, fontPx: 13 })
		).toEqual({ label: 'Health', showChange: false });
	});

	it('has no change to show before the first quotes arrive', () => {
		expect(
			fitSectorHeader({ width: 560, name: 'Health Care', changeTextLength: 0, fontPx: 13 })
				.showChange
		).toBe(false);
	});
});
