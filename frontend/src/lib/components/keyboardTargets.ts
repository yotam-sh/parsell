/**
 * Which keyboard targets own their own editing shortcuts. Page-level shortcuts (Control+Z to
 * undo a removal) must step aside for these, or a guest typing in a field would lose their
 * text-undo to a board action.
 */

/** Input types that are buttons or toggles rather than places to type. */
const NON_TEXT_INPUT_TYPES = new Set(['radio', 'checkbox', 'button', 'submit', 'reset', 'range']);

/** Whether `target` is somewhere the user types text, so it keeps its own undo. */
export function isTextEntryElement(target: EventTarget | null): boolean {
	if (target instanceof HTMLInputElement) {
		return !NON_TEXT_INPUT_TYPES.has(target.type);
	}
	// Compared with `=== true`: some DOM implementations (jsdom in tests) leave
	// isContentEditable undefined, and this function must return a boolean.
	return (
		target instanceof HTMLTextAreaElement ||
		(target instanceof HTMLElement && target.isContentEditable === true)
	);
}
