<script lang="ts">
	/** Preview, save as a file, or publish: the same choice the CLIs ask. */
	import { outcomeOptions, type Outcome } from './tool.js';

	let {
		value = $bindable<Outcome>('preview'),
		target,
		file = true
	}: {
		value?: Outcome;
		/** Where publishing writes, e.g. "Bluesky". */
		target: string;
		/** Whether saving a JSON file is offered. */
		file?: boolean;
	} = $props();

	const name = $props.id();
	const options = $derived(outcomeOptions(target, { file }));
</script>

<fieldset class="outcomes">
	<legend class="field-label">What should happen next?</legend>
	{#each options as option (option.value)}
		<label class="outcome" class:selected={value === option.value}>
			<input type="radio" {name} value={option.value} bind:group={value} />
			<span class="outcome-text">
				<span class="outcome-label">{option.label}</span>
				<span class="outcome-hint">{option.hint}</span>
			</span>
		</label>
	{/each}
</fieldset>

<style>
	.outcomes {
		border: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.outcomes legend {
		margin-bottom: 0.5rem;
	}
	.outcome {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.75rem 0.9rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface-2);
		cursor: pointer;
		transition: border-color 0.15s;
	}
	.outcome.selected {
		border-color: color-mix(in srgb, var(--accent) 55%, transparent);
		background: color-mix(in srgb, var(--accent) 6%, var(--surface-2));
	}
	.outcome input {
		accent-color: var(--accent);
		margin: 0.2rem 0 0;
	}
	.outcome:has(input:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.outcome-text {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.outcome-label {
		font-size: 0.9rem;
		color: var(--text);
	}
	.outcome-hint {
		font-size: 0.75rem;
		color: var(--muted);
	}
</style>
