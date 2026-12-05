<script lang="ts">
	/** How a run ended: done, stopped part-way, or failed, with a way to start over. */
	import type { Snippet } from 'svelte';
	import { ArrowLeft, Check } from '@lucide/svelte';

	let {
		tone,
		title,
		children,
		onreset,
		resetLabel = 'Start over',
		actions
	}: {
		tone: 'success' | 'warn' | 'error';
		title: string;
		/** One or two lines of detail, e.g. how many records were written. */
		children?: Snippet;
		onreset?: () => void;
		resetLabel?: string;
		/** More buttons beside "Start over", e.g. "Download JSON". */
		actions?: Snippet;
	} = $props();
</script>

<div class="run-summary {tone}" role={tone === 'error' ? 'alert' : 'status'}>
	<p class="summary-title">
		{#if tone === 'success'}<Check size={14} />{/if}
		{title}
	</p>
	{#if children}<div class="summary-detail">{@render children()}</div>{/if}
</div>
{#if onreset || actions}
	<div class="summary-actions">
		{#if onreset}
			<button class="btn-secondary inline-flex items-center gap-1" type="button" onclick={onreset}>
				<ArrowLeft size={13} />
				{resetLabel}
			</button>
		{/if}
		{@render actions?.()}
	</div>
{/if}

<style>
	.run-summary {
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		border: 1px solid var(--border);
		border-radius: 14px;
		padding: 1.25rem;
		margin-top: 1rem;
		text-align: center;
	}
	.run-summary.success {
		border-color: color-mix(in srgb, var(--accent) 40%, transparent);
		background: linear-gradient(180deg, var(--accent-glow), var(--surface));
	}
	.summary-title {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 1rem;
		font-weight: 600;
		margin: 0 0 0.25rem;
	}
	.success .summary-title {
		color: var(--accent);
	}
	.warn .summary-title {
		color: var(--warn);
	}
	.error .summary-title {
		color: var(--error);
	}
	.summary-detail {
		font-size: 0.875rem;
		color: var(--muted);
	}
	.summary-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		justify-content: center;
		margin-top: 1rem;
	}
	.summary-actions :global(button) {
		justify-content: center;
	}
</style>
