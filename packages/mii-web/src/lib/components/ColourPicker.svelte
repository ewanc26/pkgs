<script lang="ts">
	/**
	 * Palette indices valid for the format. The real colours of each palette are
	 * not documented in any source we may use, so swatches show the index.
	 */
	let {
		label,
		value,
		max,
		disabled = false,
		onpick
	}: { label: string; value: number | undefined; max: number; disabled?: boolean; onpick: (value: number) => void } = $props();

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
	<span class="label" id={`c-${label}`}>{label}</span>
	<div role="radiogroup" aria-labelledby={`c-${label}`} class="swatches">
		{#each Array.from({ length: max + 1 }, (_, i) => i) as i (i)}
			<button
				type="button"
				role="radio"
				aria-checked={value === i}
				aria-label={`${label} ${i}`}
				tabindex={value === i || (value === undefined && i === 0) ? 0 : -1}
				{disabled}
				class:on={value === i}
				onclick={() => onpick(i)}
				onkeydown={(e) => key(e, i)}>{i}</button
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
		gap: 0.3rem;
	}
	button {
		min-width: 2.2rem;
		height: 2.2rem;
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
	button:focus-visible {
		outline: 2px solid var(--accent-bright);
		outline-offset: 2px;
	}
</style>
