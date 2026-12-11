<script lang="ts">
	/** A numbered section header: index, title, count and a hairline that runs out. */
	let { index, title, note }: { index: string; title: string; note?: string } = $props();
</script>

<header class="mx-auto mb-7 flex w-full max-w-6xl flex-wrap items-baseline gap-x-4 gap-y-1">
	<span class="font-mono text-xs text-accent">{index}</span>
	<h2 class="text-2xl font-semibold tracking-tight text-text">{title}</h2>
	{#if note}<span class="text-sm text-faint">{note}</span>{/if}
	<span aria-hidden="true" class="mb-1.5 h-px min-w-12 flex-1 bg-gradient-to-r from-line to-transparent"></span>
</header>
