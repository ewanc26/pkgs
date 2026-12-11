<script lang="ts">
	let { label }: { label: string } = $props();
</script>

<div class="flex flex-col items-center gap-5 py-10 text-sm text-muted">
	<div class="h-0.5 w-full overflow-hidden rounded-full bg-surface-2">
		<div class="h-full w-[30%] animate-[loading-slide_1.5s_infinite_ease-in-out] bg-accent"></div>
	</div>
	<span>{label}</span>
</div>
