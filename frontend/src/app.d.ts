// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	/**
	 * Build-time constant from vite.config.ts: whether the performance harness is built in (the
	 * dev server, or VITE_PARSELL_PERFORMANCE_HARNESS=true). `false` lets the bundler drop it.
	 */
	const __PARSELL_PERFORMANCE_HARNESS__: boolean;

	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
