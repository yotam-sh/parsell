<!--
The performance harness route. `__PARSELL_PERFORMANCE_HARNESS__` is a build-time constant
(vite.config.ts): `false` in a normal production build, so the bundler drops the import below
and no harness code ships; this page is then an empty shell behind a 404.
-->
<script lang="ts">
	const harnessModule = __PARSELL_PERFORMANCE_HARNESS__
		? import('#lib/performance/PerformanceHarness.svelte')
		: null;
</script>

{#if harnessModule}
	{#await harnessModule then { default: PerformanceHarness }}
		<PerformanceHarness />
	{/await}
{/if}
