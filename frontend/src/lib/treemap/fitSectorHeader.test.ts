import { describe, expect, it } from 'vitest';
import { fitSectorHeader } from './fitSectorHeader.ts';

describe('fitSectorHeader', () => {
	it('shows the change beside the name in a wide group', () => {
		expect(
			fitSectorHeader({ width: 560, nameLength: 22, changeTextLength: 7, fontPx: 13 }).showChange
		).toBe(true);
	});

	it('shows the change when a short name fits whole beside it', () => {
		expect(
			fitSectorHeader({ width: 120, nameLength: 6, changeTextLength: 6, fontPx: 13 }).showChange
		).toBe(true);
	});

	it('drops the change rather than squeeze the name to a letter', () => {
		expect(
			fitSectorHeader({ width: 85, nameLength: 11, changeTextLength: 7, fontPx: 13 }).showChange
		).toBe(false);
	});

	it('has no change to show before the first quotes arrive', () => {
		expect(
			fitSectorHeader({ width: 560, nameLength: 11, changeTextLength: 0, fontPx: 13 }).showChange
		).toBe(false);
	});
});
