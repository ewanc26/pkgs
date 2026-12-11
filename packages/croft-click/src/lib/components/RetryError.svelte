<script lang="ts">
	let { message, onRetry }: { message: string; onRetry: () => void } = $props();
</script>

<div class="flex flex-col items-center gap-3 py-6 text-center text-sm text-red-400">
	<p>{message}</p>
	<button
		type="button"
		onclick={onRetry}
		class="rounded-md border border-line bg-surface px-3 py-1 text-xs text-text transition hover:border-muted hover:bg-surface-2"
	>
		Try again
	</button>
</div>
