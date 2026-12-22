<script lang="ts">
	let {
		label,
		value,
		min,
		max,
		fallback,
		disabled = false,
		note = '',
		oninput
	}: {
		label: string;
		value: number | undefined;
		min: number;
		max: number;
		/** Documented default; the reset button is shown only when there is one. */
		fallback?: number;
		disabled?: boolean;
		note?: string;
		oninput: (value: number) => void;
	} = $props();
	const id = `r-${Math.random().toString(36).slice(2, 9)}`;
</script>

<div class="slider" class:disabled>
	<label for={id}>{label}</label>
	<input
		{id}
		type="range"
		{min}
		{max}
		step="1"
		{disabled}
		value={value ?? min}
		aria-valuetext={disabled ? `${label}: not available` : `${value} of ${min} to ${max}`}
		oninput={(e) => oninput(Number(e.currentTarget.value))}
	/>
	<output for={id}>{disabled ? '—' : value}</output>
	{#if !disabled && fallback !== undefined && value !== fallback}
		<button type="button" class="reset" onclick={() => oninput(fallback)} aria-label={`Reset ${label} to ${fallback}`}>↺</button>
	{/if}
	{#if disabled && note}<small>{note}</small>{/if}
</div>

<style>
	.slider {
		display: grid;
		grid-template-columns: 9rem 1fr 2.5rem auto;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
	}
	.slider.disabled {
		opacity: 0.45;
	}
	input[type='range'] {
		accent-color: var(--accent);
		width: 100%;
	}
	output {
		text-align: right;
		font-family: var(--font-mono);
	}
	.reset {
		background: none;
		border: 1px solid var(--border);
		color: var(--text-muted);
		border-radius: 0.3rem;
		cursor: pointer;
	}
	small {
		grid-column: 2 / -1;
		color: var(--text-dim);
	}
	@media (max-width: 36rem) {
		.slider {
			grid-template-columns: 1fr 2.5rem auto;
		}
		label {
			grid-column: 1 / -1;
		}
	}
</style>
