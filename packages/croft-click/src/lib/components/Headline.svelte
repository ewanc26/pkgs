<script lang="ts">
	import type { Activity } from "@lucide/svelte";

	let {
		value,
		label,
		icon: Icon,
		highlight,
	}: {
		value: number;
		label: string;
		icon: typeof Activity;
		highlight?: boolean;
	} = $props();
</script>

<div class="flex flex-col items-center gap-1 text-center">
	<div class="text-4xl font-bold tracking-tight tabular-nums {highlight ? 'text-accent' : 'text-text'}">
		{value}
	</div>
	<div class="flex items-center gap-1.5 text-[0.68rem] tracking-wider text-muted uppercase">
		<Icon size={12} aria-hidden="true" />
		{label}
	</div>
</div>
