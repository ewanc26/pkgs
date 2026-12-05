<script lang="ts">
	/**
	 * Sign in with an ATProto handle through the browser (OAuth). A tool that
	 * still offers another way to sign in passes it as `alternative`, shown on a
	 * second tab.
	 */
	import type { Snippet } from 'svelte';
	import { ArrowRight } from '@lucide/svelte';

	let {
		handle = $bindable(''),
		tool,
		loading = false,
		error = null,
		onsubmit,
		alternative,
		alternativeLabel = 'App password'
	}: {
		handle?: string;
		/** The tool's name, e.g. "Malachite". */
		tool: string;
		loading?: boolean;
		error?: string | null;
		onsubmit: (handle: string) => void;
		alternative?: Snippet;
		alternativeLabel?: string;
	} = $props();

	let tab = $state<'oauth' | 'alternative'>('oauth');
	const canSubmit = $derived(!loading && handle.trim().length > 0);

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (canSubmit) onsubmit(handle.trim());
	}
</script>

{#if alternative}
	<div class="sign-in-tabs" role="tablist">
		<button type="button" role="tab" aria-selected={tab === 'oauth'} class:active={tab === 'oauth'} onclick={() => (tab = 'oauth')}>
			Browser sign-in <span class="tab-badge">Recommended</span>
		</button>
		<button type="button" role="tab" aria-selected={tab === 'alternative'} class:active={tab === 'alternative'} onclick={() => (tab = 'alternative')}>
			{alternativeLabel}
		</button>
	</div>
{/if}

{#if tab === 'alternative' && alternative}
	{@render alternative()}
{:else}
	<form class="form" onsubmit={submit}>
		<label class="field">
			<span class="field-label">Handle</span>
			<input
				type="text"
				bind:value={handle}
				placeholder="you.bsky.social or a DID"
				autocomplete="username"
				autocapitalize="none"
				spellcheck="false"
			/>
		</label>
		{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
		<button class="btn-primary" type="submit" disabled={!canSubmit}>
			{#if loading}<span class="spinner"></span> Redirecting…{:else}Continue with ATProto <ArrowRight size={13} />{/if}
		</button>
		<p class="sign-in-note">
			You'll approve access on your own server, then come back here. {tool} never sees your password.
		</p>
	</form>
{/if}

<style>
	.sign-in-tabs {
		display: flex;
		gap: 0.25rem;
		padding: 0.25rem;
		margin-bottom: 1.5rem;
		border: 1px solid var(--border);
		border-radius: 12px;
		background: var(--surface-2);
	}
	.sign-in-tabs button {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		padding: 0.55rem 0.75rem;
		border-radius: 9px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--muted);
		cursor: pointer;
		font-size: 0.85rem;
		transition:
			background 0.2s,
			border-color 0.2s,
			color 0.2s;
	}
	.sign-in-tabs button:hover {
		color: var(--text);
	}
	.sign-in-tabs button.active {
		background: var(--surface);
		border-color: color-mix(in srgb, var(--accent) 45%, transparent);
		color: var(--text);
	}
	.sign-in-tabs button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.tab-badge {
		font-size: 0.6rem;
		font-family: 'JetBrains Mono', monospace;
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, transparent);
		padding: 0.1rem 0.35rem;
		border-radius: 4px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.sign-in-note {
		font-size: 0.775rem;
		color: var(--muted);
		text-align: center;
		margin: 0;
		line-height: 1.5;
	}
</style>
