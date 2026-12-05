<script lang="ts">
	/** A place to drop or choose an export file, showing what was chosen. */
	import type { Component } from 'svelte';
	import { CheckCircle2, Upload } from '@lucide/svelte';

	let {
		files = $bindable<File[]>([]),
		label,
		hint = 'Drag & drop or click to choose',
		accept,
		multiple = false,
		accepts,
		icon,
		disabled = false,
		onchange
	}: {
		files?: File[];
		/** What to drop, e.g. "Last.fm CSV". */
		label: string;
		hint?: string;
		/** The file picker's `accept`, e.g. ".csv,text/csv". */
		accept?: string;
		multiple?: boolean;
		/** Keeps only the dropped files this returns true for. */
		accepts?: (file: File) => boolean;
		icon?: Component<{ size?: number }>;
		disabled?: boolean;
		onchange?: (files: File[]) => void;
	} = $props();

	const id = $props.id();
	let dragging = $state(false);
	let picker = $state<HTMLInputElement | null>(null);

	function take(list: FileList | null | undefined) {
		let chosen = Array.from(list ?? []);
		if (accepts) chosen = chosen.filter(accepts);
		if (!multiple) chosen = chosen.slice(0, 1);
		files = chosen;
		onchange?.(chosen);
	}

	const size = (bytes: number) =>
		bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
	const total = $derived(files.reduce((sum, f) => sum + f.size, 0));
</script>

<div
	class="file-drop"
	class:dragging
	class:filled={files.length > 0}
	class:disabled
	role="button"
	tabindex={disabled ? -1 : 0}
	aria-label={`Choose ${label}`}
	aria-disabled={disabled}
	ondragover={(e) => {
		e.preventDefault();
		if (!disabled) dragging = true;
	}}
	ondragleave={() => (dragging = false)}
	ondrop={(e) => {
		e.preventDefault();
		dragging = false;
		if (!disabled) take(e.dataTransfer?.files);
	}}
	onclick={() => !disabled && picker?.click()}
	onkeydown={(e) => {
		if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
			e.preventDefault();
			picker?.click();
		}
	}}
>
	<input
		bind:this={picker}
		id={`${id}-input`}
		type="file"
		{accept}
		{multiple}
		hidden
		onchange={(e) => take((e.currentTarget as HTMLInputElement).files)}
	/>
	{#if files.length > 0}
		<span class="drop-icon done"><CheckCircle2 size={28} /></span>
		<span class="drop-filename">{files.length === 1 ? files[0]!.name : `${files.length} files`}</span>
		<span class="drop-meta">{size(total)} · click to change</span>
	{:else}
		<span class="drop-icon">
			{#if icon}{@const Icon = icon}<Icon size={28} />{:else}<Upload size={28} />{/if}
		</span>
		<span class="drop-title">{label}</span>
		<span class="drop-hint">{hint}</span>
	{/if}
</div>

<style>
	.file-drop {
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		border: 1px dashed var(--border);
		border-radius: 14px;
		padding: 1.75rem 1.25rem 1.5rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.4rem;
		text-align: center;
		cursor: pointer;
		transition:
			border-color 0.2s,
			background 0.2s,
			transform 0.2s;
	}
	.file-drop:hover,
	.file-drop.dragging {
		border-color: color-mix(in srgb, var(--accent) 60%, transparent);
		background: linear-gradient(180deg, var(--accent-glow), var(--surface));
		transform: translateY(-2px);
	}
	.file-drop.filled {
		border-style: solid;
		border-color: var(--accent);
	}
	.file-drop.disabled {
		cursor: not-allowed;
		opacity: 0.55;
		transform: none;
	}
	.file-drop:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.drop-icon {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin-bottom: 0.3rem;
		border-radius: 12px;
		color: var(--muted);
		background: var(--surface-2);
		border: 1px solid var(--border);
	}
	.file-drop:hover .drop-icon,
	.file-drop.dragging .drop-icon,
	.drop-icon.done {
		color: var(--accent);
		border-color: color-mix(in srgb, var(--accent) 35%, transparent);
	}
	.drop-icon.done {
		background: color-mix(in srgb, var(--accent) 14%, var(--surface-2));
	}
	.drop-title {
		font-size: 0.95rem;
		font-weight: 600;
		letter-spacing: -0.01em;
		color: var(--text);
	}
	.drop-filename {
		font-size: 0.825rem;
		color: var(--accent);
		font-family: 'JetBrains Mono', monospace;
		word-break: break-all;
	}
	.drop-meta,
	.drop-hint {
		font-size: 0.75rem;
		color: var(--muted);
	}
</style>
