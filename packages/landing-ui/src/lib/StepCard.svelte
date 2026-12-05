<script lang="ts">
	/** One step of a tool: an optional Back link, its heading, body and actions. */
	import type { Snippet } from 'svelte';
	import { ArrowLeft } from '@lucide/svelte';

	let {
		title,
		eyebrow,
		description,
		onback,
		children,
		actions
	}: {
		title: string;
		/** Small label above the title, e.g. "02 · Sign in". */
		eyebrow?: string;
		description?: string;
		onback?: () => void;
		children?: Snippet;
		/** Buttons along the bottom, right-aligned. */
		actions?: Snippet;
	} = $props();
</script>

<section class="card-section">
	{#if onback}
		<button class="back-btn inline-flex items-center gap-1" type="button" onclick={onback}>
			<ArrowLeft size={13} /> Back
		</button>
	{/if}
	{#if eyebrow}<p class="step-eyebrow">{eyebrow}</p>{/if}
	<h2 class="section-title">{title}</h2>
	{#if description}<p class="section-sub">{description}</p>{/if}
	{@render children?.()}
	{#if actions}
		<div class="step-actions">{@render actions()}</div>
	{/if}
</section>

<style>
	.step-eyebrow {
		font-size: 0.68rem;
		font-family: 'JetBrains Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		color: var(--accent);
		margin: 0 0 0.5rem;
	}
	.step-actions {
		display: flex;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1.5rem;
	}
</style>
