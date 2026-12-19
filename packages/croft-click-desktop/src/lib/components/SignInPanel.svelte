<script lang="ts">
	import { ArrowRight, ExternalLink } from '@lucide/svelte';
	import type { UiError } from '../diagnostics/report';
	import ErrorPanel from './ErrorPanel.svelte';

	let {
		tool = 'Malachite',
		signingIn = false,
		waiting = false,
		authUrl = null,
		error = null,
		diagnostics = '',
		info = '',
		onsignin,
		onopenurl,
		oncancel
	}: {
		tool?: string;
		signingIn?: boolean;
		waiting?: boolean;
		authUrl?: string | null;
		error?: UiError | null;
		diagnostics?: string;
		info?: string;
		onsignin: (identifier: string) => void;
		onopenurl: () => void;
		oncancel: () => void;
	} = $props();

	let handle = $state('');
	const canSubmit = $derived(!signingIn && handle.trim().length > 0);

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		if (canSubmit) onsignin(handle.trim());
	}
</script>

<div class="signin">
	{#if error}
		<ErrorPanel {error} {diagnostics} />
	{/if}
	{#if info}
		<p class="signin-info" role="status">{info}</p>
	{/if}

	{#if waiting}
		<div class="waiting-card" role="status">
			<span class="spinner" aria-hidden="true"></span>
			<div>
				<p class="waiting-title">Finish signing in in your browser</p>
				<p class="waiting-detail">
					Approve the request on your own server, then come back to this window. It will update by
					itself. If your browser did not open, use the button below.
				</p>
				<div class="waiting-actions">
					{#if authUrl}
						<button type="button" class="btn-secondary compact" onclick={onopenurl}>
							<ExternalLink size={13} aria-hidden="true" /> Open sign-in page again
						</button>
					{/if}
					<button type="button" class="btn-secondary compact" onclick={oncancel}
						>Cancel sign-in</button
					>
				</div>
			</div>
		</div>
	{:else if signingIn}
		<p class="signin-status" role="status">
			<span class="spinner" aria-hidden="true"></span> Finding your account...
		</p>
	{:else}
		<form class="form" onsubmit={submit}>
			<label class="field">
				<span class="field-label">Handle or DID</span>
				<input
					type="text"
					bind:value={handle}
					placeholder="you.bsky.social or did:plc:..."
					autocomplete="username"
					autocapitalize="none"
					spellcheck="false"
					aria-describedby="signin-help"
				/>
			</label>
			<button class="btn-primary" type="submit" disabled={!canSubmit}>
				Continue with AT Protocol <ArrowRight size={13} aria-hidden="true" />
			</button>
			<p class="signin-note" id="signin-help">
				You approve access on your own server in your browser, then come back here. {tool} never sees
				your password, and your tokens stay in the operating system keychain.
			</p>
		</form>
	{/if}
</div>

<style>
	.signin {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.field-label {
		font-size: 0.78rem;
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		letter-spacing: 0.04em;
	}
	.field input {
		width: 100%;
		padding: 0.68rem 0.8rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: color-mix(in srgb, var(--bg) 65%, #000);
		color: var(--text);
		font: inherit;
		font-size: 0.92rem;
	}
	.field input::placeholder {
		color: var(--text-dim);
	}
	.field input:focus-visible {
		border-color: var(--accent);
	}
	.signin-note {
		font-size: 0.775rem;
		color: var(--muted);
		line-height: 1.55;
		margin: 0;
		text-align: center;
	}
	.signin-info {
		margin: 0 0 0.75rem;
		padding: 0.55rem 0.75rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface-2);
		color: var(--muted);
		font-size: 0.82rem;
	}
	.signin-status {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--muted);
		font-size: 0.88rem;
		margin: 0.25rem 0 0;
	}
	.waiting-card {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.9rem 1rem;
		border-radius: 10px;
		border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border));
		background: var(--surface-2);
	}
	.waiting-title {
		margin: 0 0 0.3rem;
		font-size: 0.9rem;
		font-weight: 600;
	}
	.waiting-detail {
		margin: 0 0 0.65rem;
		font-size: 0.8rem;
		line-height: 1.55;
		color: var(--muted);
	}
	.waiting-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.waiting-actions :global(.btn-secondary) {
		width: auto;
		margin-top: 0;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.75rem;
		font-size: 0.8rem;
	}
</style>
