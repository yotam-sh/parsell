// Reports the JavaScript a browser downloads to show `/`, gzipped, against the ADR 0005 budget
// (under 100 KB compressed). Run after `npm run build`: `npm run measure:bundle`.
//
// First load = every module the SPA fallback page (build/index.html) preloads or imports, plus
// the static-import closure of the node that renders the root page (src/routes/+page.svelte).
// Other routes (the performance harness, the error page) load only when visited and are not
// counted. Compression uses gzip level 9, the default of Starlette's GZipMiddleware.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_KILOBYTES = 100;
const buildDirectory = 'build';
const manifestPath = '.svelte-kit/output/client/.vite/manifest.json';
const generatedNodesDirectory = '.svelte-kit/generated/build/client-optimized/nodes';

const manifest = /** @type {Record<string, { file: string, imports?: string[] }>} */ (
	JSON.parse(readFileSync(manifestPath, 'utf8'))
);
const fallbackPage = readFileSync(join(buildDirectory, 'index.html'), 'utf8');

/** Output files (relative to the build directory) the browser loads first. */
const firstLoadFiles = new Set(
	[...fallbackPage.matchAll(/(?:href="|import\(")\/(_app\/immutable\/[^"]+\.js)"/g)].map(
		(match) => /** @type {string} */ (match[1])
	)
);

/** Add a manifest entry's file and everything it imports statically. */
function addWithStaticImports(/** @type {string} */ manifestKey) {
	const entry = manifest[manifestKey];
	if (!entry || firstLoadFiles.has(entry.file + '#visited')) return;
	firstLoadFiles.add(entry.file);
	firstLoadFiles.add(entry.file + '#visited');
	for (const importedKey of entry.imports ?? []) addWithStaticImports(importedKey);
}

const rootPageNodeKey = Object.keys(manifest).find((manifestKey) => {
	const nodeMatch = manifestKey.match(/client-optimized\/nodes\/(\d+)\.js$/);
	if (!nodeMatch) return false;
	const generatedNode = readFileSync(join(generatedNodesDirectory, `${nodeMatch[1]}.js`), 'utf8');
	return generatedNode.includes('src/routes/+page.svelte');
});
if (!rootPageNodeKey) throw new Error('Could not find the node for src/routes/+page.svelte');
addWithStaticImports(rootPageNodeKey);

const rows = [...firstLoadFiles]
	.filter((file) => !file.endsWith('#visited'))
	.map((file) => {
		const contents = readFileSync(join(buildDirectory, file));
		return { file, rawBytes: contents.length, gzipBytes: gzipSync(contents, { level: 9 }).length };
	})
	.sort((first, second) => second.gzipBytes - first.gzipBytes);

const kilobytes = (/** @type {number} */ bytes) => (bytes / 1024).toFixed(1).padStart(7);
for (const row of rows) {
	console.log(
		`${kilobytes(row.gzipBytes)} KB gzip  ${kilobytes(row.rawBytes)} KB raw  ${row.file}`
	);
}
const totalGzipBytes = rows.reduce((sum, row) => sum + row.gzipBytes, 0);
const totalRawBytes = rows.reduce((sum, row) => sum + row.rawBytes, 0);
console.log(
	`${kilobytes(totalGzipBytes)} KB gzip  ${kilobytes(totalRawBytes)} KB raw  total first-load JavaScript (${rows.length} files, budget ${BUDGET_KILOBYTES} KB gzip)`
);
if (totalGzipBytes > BUDGET_KILOBYTES * 1024) {
	console.error(`Over budget: ADR 0005 allows ${BUDGET_KILOBYTES} KB of compressed JavaScript.`);
	process.exitCode = 1;
}
