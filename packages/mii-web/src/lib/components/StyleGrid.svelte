<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Grid } from '../editor/grids.ts';

	let {
		label,
		grid,
		value,
		disabledAbove,
		onpick,
		preview
	}: {
		label: string;
		grid: Grid;
		value: number | undefined;
		/** Styles above this ID are greyed out (the format cannot store them). */
		disabledAbove?: number;
		onpick: (id: number) => void;
		/** Picture for a style; without it a cell shows only its number. */
		preview?: Snippet<[number]>;
	} = $props();

	let page = $state(0);
	const COLUMNS = 3;
	const cells = $derived(grid.pages[Math.min(page, grid.pages.length - 1)] ?? []);
	// Jump to the page that holds the current value when it changes from outside.
	$effect(() => {
		const at = grid.pages.findIndex((p) => p.some((c) => c.id === value));
		if (at >= 0) page = at;
	});

	function key(event: KeyboardEvent, index: number) {
		const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS };
		const delta = step[event.key];
		if (delta === undefined) return;
		event.preventDefault();
		let next = index + delta;
		if (next < 0 || next >= cells.length) return;
		const btns = (event.currentTarget as HTMLElement).parentElement!.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
		const target = (event.currentTarget as HTMLElement).parentElement!.querySelectorAll<HTMLButtonElement>('button')[next];
		if (target && !target.disabled) target.focus();
		else btns[0]?.focus();
	}
	const ok = (id: number) => disabledAbove === undefined || id <= disabledAbove;
</script>

<div class="grid-wrap">
	<div class="head">
		<span id={`g-${label}`}>{label}</span>
		{#if grid.pages.length > 1}
			<span class="pager">
				<button type="button" onclick={() => (page = Math.max(0, page - 1))} disabled={page === 0} aria-label={`${label}: previous page`}>‹</button>
				<span aria-live="polite">Page {page + 1} of {grid.pages.length}</span>
				<button type="button" onclick={() => (page = Math.min(grid.pages.length - 1, page + 1))} disabled={page >= grid.pages.length - 1} aria-label={`${label}: next page`}>›</button>
			</span>
		{/if}
	</div>
	<div role="radiogroup" aria-labelledby={`g-${label}`} class="cells" style={`--cols:${COLUMNS}`}>
		{#each cells as cell, i (cell.id)}
			{@const allowed = cell.enabled && ok(cell.id)}
			<button
				type="button"
				role="radio"
				aria-checked={value === cell.id}
				aria-label={`${label} ${cell.id}${allowed ? '' : ' (not available in this format)'}`}
				title={allowed ? `${label} ${cell.id}` : `${label} ${cell.id}: not available in this format`}
				disabled={!allowed}
				tabindex={value === cell.id || (!cells.some((c) => c.id === value) && i === 0) ? 0 : -1}
				class:on={value === cell.id}
				onclick={() => onpick(cell.id)}
				class:pictured={preview}
				onkeydown={(e) => key(e, i)}>{#if preview}<span class="picture">{@render preview(cell.id)}</span>{/if}<span class="id">{cell.id}</span></button
			>
		{/each}
	</div>
	{#if !grid.editorOrder}
		<small>Shown in numeric order: the Wii's in-game order isn't documented.</small>
	{/if}
</div>

<style>
	.grid-wrap {
		display: grid;
		gap: 0.4rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 0.85rem;
		color: var(--text-muted);
	}
	.pager {
		display: inline-flex;
		gap: 0.5rem;
		align-items: center;
	}
	.cells {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(3rem, 1fr));
		gap: 0.35rem;
		max-width: 27rem;
	}
	.cells button {
		height: 2.8rem;
		border-radius: 0.5rem;
		border: 1px solid var(--border);
		background: var(--surface-2);
		color: var(--text);
		cursor: pointer;
		font-family: var(--font-mono);
	}
	.cells button.pictured {
		position: relative;
		height: auto;
		aspect-ratio: 4 / 3;
		padding: 0;
		overflow: hidden;
		background: #dfeaf1;
	}
	.cells .picture {
		position: absolute;
		inset: 0;
	}
	.pictured .id {
		position: absolute;
		right: 0.3rem;
		bottom: 0.15rem;
		font-size: 0.7rem;
		padding: 0 0.25rem;
		border-radius: 0.25rem;
		background: rgb(7 19 28 / 0.72);
		color: #fff;
	}
	.cells button.pictured:hover:not(:disabled) {
		border-color: var(--accent);
	}
	.cells button.pictured.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent);
		background: #dfeaf1;
	}
	.cells button.on {
		border-color: var(--accent);
		background: var(--accent-glow);
		color: var(--accent-bright);
	}
	.cells button:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}
	button:focus-visible {
		outline: 2px solid var(--accent-bright);
		outline-offset: 2px;
	}
	.pager button {
		background: none;
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 0.4rem;
		cursor: pointer;
		min-width: 2.2rem;
		height: 2.2rem;
	}
	small {
		color: var(--text-dim);
	}
</style>
