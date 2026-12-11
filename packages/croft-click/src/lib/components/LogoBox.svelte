<script lang="ts">
	let { src, alt, accent }: { src: string; alt: string; accent: string } = $props();
</script>

<span
	class="grid h-6 w-6 shrink-0 place-items-center rounded-md border"
	style="background: color-mix(in srgb, {accent} 15%, var(--color-surface-2)); border-color: color-mix(in srgb, {accent} 30%, transparent);"
>
	<img {src} {alt} width="14" height="14" />
</span>
