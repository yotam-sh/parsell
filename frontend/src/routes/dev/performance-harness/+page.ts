import { error } from '@sveltejs/kit';
import { dev } from '$app/env';

/**
 * The performance harness (frontend/README.md, "Performance budgets") exists in the dev server
 * and in builds made with VITE_PARSELL_PERFORMANCE_HARNESS=true for measuring. Everywhere else
 * it is not found.
 */
export function load() {
	if (!dev && import.meta.env.VITE_PARSELL_PERFORMANCE_HARNESS !== 'true') {
		error(404, 'Not found');
	}
}
