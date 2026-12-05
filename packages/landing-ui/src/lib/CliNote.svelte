<script lang="ts">
	/** Points large jobs at the tool's command-line version. */
	import { Terminal } from '@lucide/svelte';

	let {
		tool,
		command,
		reason = 'For large exports, the command-line version is faster and can resume where it stopped.'
	}: {
		tool: string;
		/** How to run it, e.g. "npx @ewanc26/malachite". */
		command: string;
		reason?: string;
	} = $props();
</script>

<aside class="cli-note" aria-label={`${tool} on the command line`}>
	<span class="cli-icon"><Terminal size={16} /></span>
	<p>
		{reason}
		<code>{command}</code>
	</p>
</aside>

<style>
	.cli-note {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
		padding: 0.75rem 1rem;
		margin-bottom: 1.5rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface);
		font-size: 0.8rem;
		color: var(--muted);
		line-height: 1.55;
	}
	.cli-note p {
		margin: 0;
	}
	.cli-icon {
		color: var(--accent);
		flex-shrink: 0;
		margin-top: 0.1rem;
	}
	code {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.85em;
		color: var(--accent);
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 4px;
		padding: 0.05rem 0.35rem;
		white-space: nowrap;
	}
</style>
