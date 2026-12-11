<script lang="ts">
	import { RefreshCw } from "@lucide/svelte";

	/** Shared header for the live stat panels: icon, mono label, refresh control. */
	let {
		icon: Icon,
		label,
		loading,
		onRefresh,
		refreshLabel,
	}: {
		icon: typeof RefreshCw;
		label: string;
		loading: boolean;
		onRefresh: () => void;
		refreshLabel: string;
	} = $props();
</script>

<div class="mb-6 flex items-center justify-between">
	<div class="eyebrow flex items-center gap-2 text-muted">
		<Icon size={14} class="text-accent" aria-hidden="true" />
		{label}
	</div>
	<button
		type="button"
		onclick={onRefresh}
		disabled={loading}
		title={refreshLabel}
		aria-label={refreshLabel}
		class="grid h-8 w-8 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-text disabled:cursor-default disabled:opacity-30"
	>
		<RefreshCw size={13} class={loading ? "spin" : undefined} aria-hidden="true" />
	</button>
</div>
