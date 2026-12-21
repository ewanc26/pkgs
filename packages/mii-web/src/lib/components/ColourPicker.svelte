<script lang="ts">
	/**
	 * Palette indices valid for the format. With `swatches`, each shows an approximate colour
	 * and its name; without, or past the end of them, it shows the index.
	 */
	import type { Swatch } from '../preview/palette.ts';

	let {
		label,
		value,
		max,
		disabled = false,
		swatches = [],
		onpick
	}: { label: string; value: number | undefined; max: number; disabled?: boolean; swatches?: Swatch[]; onpick: (value: number) => void } = $props();

	function key(event: KeyboardEvent, i: number) {
		const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? i + 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? i - 1 : null;
		if (next === null || next < 0 || next > max) return;
		event.preventDefault();
		onpick(next);
		// currentTarget is null once dispatch ends, so take the group first.
		const group = (event.currentTarget as HTMLElement).parentElement;
		queueMicrotask(() => group?.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus());
	}
</script>

<div class="field" class:disabled>
	<span class="label" id={`c-${label}`}>{label}{#if value !== undefined && swatches[value]}<b>{swatches[value].name}</b>{/if}</span>
	<div role="radiogroup" aria-labelledby={`c-${label}`} class="swatches">
		{#each Array.from({ length: max + 1 }, (_, i) => i) as i (i)}
			<button
				type="button"
				role="radio"
				aria-checked={value === i}
				aria-label={swatches[i] ? `${label}: ${swatches[i].name}` : `${label} ${i}`}
				title={swatches[i]?.name}
				style:--swatch={swatches[i]?.hex}
				class:swatch={swatches[i]}
				tabindex={value === i || (value === undefined && i === 0) ? 0 : -1}
				{disabled}
				class:on={value === i}
				onclick={() => onpick(i)}
				onkeydown={(e) => key(e, i)}>{swatches[i] ? '' : i}</button
			>
		{/each}
	</div>
</div>

<style>
	.field {
		display: grid;
		gap: 0.3rem;
	}
	.field.disabled {
		opacity: 0.45;
	}
	.label {
		font-size: 0.85rem;
		color: var(--text-muted);
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 0.55rem;
		padding: 0.25rem;
	}
	button {
		min-width: 2.4rem;
		height: 2.4rem;
		border-radius: 0.4rem;
		border: 1px solid var(--border);
		background: var(--surface-2);
		color: var(--text);
		cursor: pointer;
		font-family: var(--font-mono);
	}
	button.on {
		border-color: var(--accent);
		background: var(--accent-glow);
		color: var(--accent-bright);
	}
	button.swatch {
		border-radius: 50%;
		background: var(--swatch);
		border: 2px solid var(--surface);
		box-shadow: 0 0 0 1px var(--border);
	}
	button.swatch.on {
		box-shadow: 0 0 0 3px var(--accent);
	}
	.label b {
		margin-left: 0.5rem;
		font-weight: 500;
		color: var(--text);
	}
	button:focus-visible {
		outline: 2px solid var(--accent-bright);
		outline-offset: 2px;
	}
</style>
