<script lang="ts">
	import { AlertTriangle, Clipboard, X } from '@lucide/svelte';
	import type { UiError } from '../diagnostics/report';
	import { copyToClipboard } from '../files/read';

	let {
		error,
		diagnostics = '',
		ondismiss
	}: {
		error: UiError;
		diagnostics?: string;
		ondismiss?: () => void;
	} = $props();

	let copyState = $state<'idle' | 'copied' | 'failed'>('idle');
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copyDiagnostics(): Promise<void> {
		const ok = await copyToClipboard(diagnostics || error.technical);
		copyState = ok ? 'copied' : 'failed';
		clearTimeout(timer);
		timer = setTimeout(() => (copyState = 'idle'), 3000);
	}
</script>

<div class="error-panel" role="alert">
	<div class="error-head">
		<AlertTriangle size={17} aria-hidden="true" />
		<p class="error-plain">{error.plain}</p>
		{#if ondismiss}
			<button type="button" class="dismiss" onclick={ondismiss} aria-label="Dismiss message">
				<X size={15} aria-hidden="true" />
			</button>
		{/if}
	</div>

	{#if error.technical}
		<details class="error-details">
			<summary>Technical details</summary>
			<pre>{error.technical}</pre>
		</details>
	{/if}

	<div class="error-actions">
		<button type="button" class="copy-btn" onclick={copyDiagnostics}>
			<Clipboard size={13} aria-hidden="true" />
			Copy diagnostics
		</button>
		<span class="copy-status" role="status" aria-live="polite">
			{#if copyState === 'copied'}Copied. Tokens and file contents are never included.{/if}
			{#if copyState === 'failed'}Could not copy. Select the technical details and copy them
				instead.{/if}
		</span>
	</div>
</div>

<style>
	.error-panel {
		border: 1px solid color-mix(in srgb, var(--error) 55%, var(--border));
		background: color-mix(in srgb, var(--error) 8%, var(--surface));
		border-radius: 12px;
		padding: 0.9rem 1rem;
		margin-bottom: 1.25rem;
	}
	.error-head {
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
	}
	.error-head :global(svg) {
		color: var(--error);
		flex-shrink: 0;
		margin-top: 0.1rem;
	}
	.error-plain {
		margin: 0;
		flex: 1;
		font-size: 0.9rem;
		line-height: 1.55;
		color: var(--text);
	}
	.dismiss {
		background: none;
		border: none;
		color: var(--muted);
		cursor: pointer;
		padding: 0.15rem;
		border-radius: 6px;
		display: grid;
		place-items: center;
	}
	.dismiss:hover {
		color: var(--text);
	}
	.error-details {
		margin: 0.65rem 0 0 1.85rem;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.error-details summary {
		cursor: pointer;
		color: var(--muted);
		width: fit-content;
	}
	.error-details summary:hover {
		color: var(--text);
	}
	.error-details pre {
		margin: 0.5rem 0 0;
		padding: 0.65rem 0.75rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: color-mix(in srgb, var(--bg) 75%, #000);
		color: var(--text);
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.72rem;
		line-height: 1.55;
		white-space: pre-wrap;
		word-break: break-word;
		max-height: 14rem;
		overflow: auto;
	}
	.error-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin: 0.65rem 0 0 1.85rem;
	}
	.copy-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.32rem 0.6rem;
		border-radius: 6px;
		border: 1px solid var(--border);
		background: var(--surface-2);
		color: var(--text);
		font: inherit;
		font-size: 0.76rem;
		cursor: pointer;
	}
	.copy-btn:hover {
		border-color: var(--accent);
		color: var(--accent-bright);
	}
	.copy-status {
		font-size: 0.74rem;
		color: var(--muted);
	}
</style>
