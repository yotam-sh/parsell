// Browser APIs that jsdom does not implement, stubbed just enough for component tests.

/** Define `name` on `target` only when the environment lacks a working one. */
function defineWhenMissing(target: object, name: string, value: unknown): void {
	if (Reflect.get(target, name) === undefined) {
		Object.defineProperty(target, name, { value, configurable: true, writable: true });
	}
}

if (typeof window !== 'undefined') {
	// Svelte's size bindings (bind:clientWidth) observe elements with ResizeObserver.
	defineWhenMissing(
		window,
		'ResizeObserver',
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		}
	);

	// Some jsdom versions implement <dialog> without showModal() and close().
	defineWhenMissing(
		HTMLDialogElement.prototype,
		'showModal',
		function showModal(this: HTMLDialogElement) {
			this.setAttribute('open', '');
		}
	);
	defineWhenMissing(HTMLDialogElement.prototype, 'close', function close(this: HTMLDialogElement) {
		this.removeAttribute('open');
		this.dispatchEvent(new Event('close'));
	});

	defineWhenMissing(window, 'matchMedia', (query: string) => ({
		matches: false,
		media: query,
		onchange: null,
		addEventListener() {},
		removeEventListener() {},
		addListener() {},
		removeListener() {},
		dispatchEvent: () => false
	}));

	defineWhenMissing(Element.prototype, 'scrollIntoView', function scrollIntoView() {});
}
