import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';

/**
 * Where the FastAPI backend listens during development. The browser only ever talks to its
 * own origin; Vite forwards `/api` (HTTP and the `/api/live` WebSocket) to the backend, which
 * mirrors production, where FastAPI serves this build from the same origin (ADR 0004).
 */
const BACKEND_ORIGIN = process.env.PARSELL_BACKEND_ORIGIN ?? 'http://127.0.0.1:8000';

const apiProxy = {
	'/api': { target: BACKEND_ORIGIN, ws: true }
};

export default defineConfig(({ command, mode }) => ({
	define: {
		// The performance harness ships only in the dev server and in builds made for measuring
		// (VITE_PARSELL_PERFORMANCE_HARNESS=true); as a constant, `false` lets the bundler drop it.
		__PARSELL_PERFORMANCE_HARNESS__: JSON.stringify(
			command === 'serve' ||
				loadEnv(mode, process.cwd(), 'VITE_').VITE_PARSELL_PERFORMANCE_HARNESS === 'true'
		)
	},
	plugins: [
		sveltekit({
			compilerOptions: {
				// Runes everywhere except third-party libraries. Can be removed with Svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Single-page app: every route falls back to index.html, which FastAPI serves for
			// any path it does not own (ADR 0005). Nothing is prerendered because every page
			// needs live data.
			adapter: adapter({ fallback: 'index.html' })
		}),
		svelteTesting()
	],
	server: { proxy: apiProxy },
	preview: { proxy: apiProxy },
	test: {
		environment: 'jsdom',
		include: ['src/**/*.test.ts'],
		setupFiles: ['./src/test-setup.ts'],
		expect: { requireAssertions: true }
	}
}));
