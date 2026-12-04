import { describe, expect, it } from 'vitest';
import { isTextEntryElement } from './keyboardTargets.ts';

function inputOfType(type: string): HTMLInputElement {
	const input = document.createElement('input');
	input.type = type;
	return input;
}

describe('isTextEntryElement', () => {
	it('treats text-like inputs and text areas as places that keep their own undo', () => {
		for (const type of ['text', 'search', 'email', 'url', 'number']) {
			expect(isTextEntryElement(inputOfType(type))).toBe(true);
		}
		expect(isTextEntryElement(document.createElement('textarea'))).toBe(true);
	});

	it('lets page shortcuts through on buttons, toggles and plain elements', () => {
		for (const type of ['checkbox', 'radio', 'button', 'submit', 'reset', 'range']) {
			expect(isTextEntryElement(inputOfType(type))).toBe(false);
		}
		expect(isTextEntryElement(document.createElement('button'))).toBe(false);
		expect(isTextEntryElement(document.createElement('div'))).toBe(false);
		expect(isTextEntryElement(null)).toBe(false);
	});
});
