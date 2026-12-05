<script lang="ts">
	/** A run's log, coloured by level and kept scrolled to the latest line. */
	import type { LogEntry } from './tool.js';

	let {
		entries,
		placeholder = 'Starting…',
		height = '320px'
	}: {
		entries: readonly LogEntry[];
		/** Shown before the first line arrives. */
		placeholder?: string;
		height?: string;
	} = $props();

	const COLOURS: Record<string, string> = {
		debug: 'var(--muted)',
		info: 'var(--text)',
		success: 'var(--accent)',
		progress: 'var(--muted)',
		warn: 'var(--warn)',
		error: 'var(--error)',
		section: 'var(--accent)'
	};

	let el = $state<HTMLElement | null>(null);
	$effect(() => {
		if (entries.length > 0 && el) el.scrollTop = el.scrollHeight;
	});

	const time = (ms: number) => new Date(ms).toTimeString().slice(0, 8);
</script>

<div class="run-log" style:height bind:this={el} role="log" aria-live="polite">
	{#each entries as entry}
		<div class="log-line" style:color={COLOURS[entry.level] ?? 'var(--text)'}>
			{#if entry.level === 'section'}
				<span class="log-section">{entry.message}</span>
			{:else}
				{#if entry.timestamp}<span class="log-ts">{time(entry.timestamp)}</span>{/if}
				<span>{entry.message}</span>
			{/if}
		</div>
	{:else}
		<div class="log-line" style:color="var(--muted)">{placeholder}</div>
	{/each}
</div>

<style>
	.run-log {
		background: color-mix(in srgb, var(--bg) 70%, #000);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 0.75rem 1rem;
		overflow-y: auto;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.78rem;
		line-height: 1.65;
	}
	.log-line {
		display: flex;
		align-items: baseline;
		gap: 0.625rem;
		word-break: break-word;
	}
	.log-ts {
		color: var(--muted);
		opacity: 0.6;
		flex-shrink: 0;
		font-size: 0.7rem;
	}
	.log-section {
		font-weight: 500;
		letter-spacing: 0.04em;
		width: 100%;
	}
</style>
