<script lang="ts">
	import { createBrowserDependencies } from '#lib/board/guestBoardScreenDependencies.ts';
	import GuestBoardScreen from '#lib/components/GuestBoardScreen.svelte';
</script>

<svelte:head>
	<title>Parsell</title>
	<meta name="description" content="A live stock treemap across exchanges." />
</svelte:head>

<GuestBoardScreen dependencies={createBrowserDependencies()} />
