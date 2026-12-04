import { error } from '@sveltejs/kit';

/**
 * The performance harness (frontend/README.md, "Performance budgets") exists in the dev server
 * and in builds made with VITE_PARSELL_PERFORMANCE_HARNESS=true for measuring. Everywhere else
 * it is not found, and its code is not in the build (`__PARSELL_PERFORMANCE_HARNESS__`).
 */
export function load() {
	if (!__PARSELL_PERFORMANCE_HARNESS__) error(404, 'Not found');
}
