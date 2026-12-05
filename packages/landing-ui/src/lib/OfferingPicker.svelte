<script lang="ts" generics="T extends string">
	/** Cards for what a tool offers (its platforms or modes), grouped when they have groups. */
	import type { ToolOffering } from './tool.js';

	let {
		offerings,
		onselect,
		selected
	}: {
		offerings: readonly ToolOffering<T>[];
		onselect: (value: T) => void;
		/** Marks the current choice, when there is one. */
		selected?: T | null;
	} = $props();

	const groups = $derived.by(() => {
		const out: { name?: string; items: ToolOffering<T>[] }[] = [];
		for (const offering of offerings) {
			const last = out.at(-1);
			if (last && last.name === offering.group) last.items.push(offering);
			else out.push({ name: offering.group, items: [offering] });
		}
		return out;
	});
</script>

{#each groups as group}
	{#if group.name && groups.length > 1}<p class="offering-group">{group.name}</p>{/if}
	<div class="offering-grid">
		{#each group.items as offering (offering.value)}
			<button
				class="offering-card"
				class:selected={selected === offering.value}
				type="button"
				aria-pressed={selected === undefined ? undefined : selected === offering.value}
				onclick={() => onselect(offering.value)}
			>
				{#if offering.icon}<span class="offering-icon"><offering.icon size={20} /></span>{/if}
				<span class="offering-title">{offering.label}</span>
				{#if offering.hint}<span class="offering-hint">{offering.hint}</span>{/if}
			</button>
		{/each}
	</div>
{/each}

<style>
	.offering-group {
		font-size: 0.68rem;
		font-family: 'JetBrains Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: var(--muted);
		margin: 1rem 0 0.6rem;
	}
	.offering-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 0.85rem;
	}
	.offering-card {
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		border: 1px solid var(--border);
		border-radius: 14px;
		padding: 1.3rem 1.15rem 1.2rem;
		cursor: pointer;
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		color: var(--text);
		transition:
			border-color 0.2s,
			transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 0.2s;
	}
	.offering-card:hover,
	.offering-card.selected {
		border-color: color-mix(in srgb, var(--accent) 60%, transparent);
		transform: translateY(-2px);
		box-shadow: 0 18px 36px -22px color-mix(in srgb, var(--accent) 50%, transparent);
	}
	.offering-card:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.offering-icon {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		margin-bottom: 0.35rem;
		border-radius: 10px;
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 14%, var(--surface-2));
		border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
	}
	.offering-title {
		font-size: 0.95rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.offering-hint {
		font-size: 0.78rem;
		color: var(--muted);
		line-height: 1.5;
	}
</style>
