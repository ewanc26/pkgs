<script lang="ts">
	import { ArrowRight, Eye, EyeOff } from '@lucide/svelte';
	import { SignInForm, StepCard } from '@ewanc26/landing-ui';
	import { login } from '#lib/core/auth.js';
	import { signInWithOAuth } from '#lib/core/oauth.js';
	import type { Client } from '@atproto/lex';
	import {
		saveCredentials,
		loadCredentials,
		hasSavedCredentials,
	} from '#lib/core/web-cache.js';

	let {
		onauth,
		onback,
	}: {
		onauth: (client: Client) => void;
		onback: () => void;
	} = $props();

	// ─── OAuth state ─────────────────────────────────────────────────────────────

	let oauthHandle  = $state('');
	let oauthLoading = $state(false);
	let oauthError   = $state<string | null>(null);

	async function doOAuth(handle: string) {
		oauthError   = null;
		oauthLoading = true;
		try {
			await signInWithOAuth(handle);
			// Never reached — signInWithOAuth redirects away.
		} catch (err: any) {
			oauthError   = err.message ?? 'OAuth sign-in failed';
			oauthLoading = false;
		}
	}

	// ─── App-password state ───────────────────────────────────────────────────────

	let handle      = $state('');
	let password    = $state('');
	let pdsOverride = $state('');

	let showPassword = $state(false);
	let showAdvanced = $state(false);
	let authError    = $state<string | null>(null);
	let authLoading  = $state(false);
	let rememberMe   = $state(true);

	// Check for saved credentials on mount
	let savedCreds = $state<{ handle: string; password: string } | null>(null);

	// Only attempt to load saved credentials once (avoids re-reading on every reactive cycle)
	let _credsLoaded = false;

	function ensureCredsLoaded() {
		if (!_credsLoaded) {
			_credsLoaded = true;
			const c = loadCredentials();
			if (c) {
				savedCreds = c;
				handle = c.handle;
				password = c.password;
			}
		}
	}

	// Saved app-password credentials only prefill that tab's fields.
	ensureCredsLoaded();

	async function doAuth() {
		authError   = null;
		authLoading = true;
		try {
			onauth(await login(handle.trim(), password, pdsOverride.trim() || undefined));
			// Save credentials only on successful login.
			if (rememberMe) {
				saveCredentials(handle.trim(), password);
			}
		} catch (err: any) {
			authError = err.message ?? 'Login failed';
		} finally {
			authLoading = false;
		}
	}
</script>

<StepCard eyebrow="Sign in" title="Sign in to ATProto" {onback}>
	<SignInForm tool="Malachite" bind:handle={oauthHandle} loading={oauthLoading} error={oauthError} onsubmit={doOAuth}>
		{#snippet alternative()}
			<p class="section-sub">
				Use your Bluesky handle and an
				<a href="https://bsky.app/settings/app-passwords" target="_blank" rel="noopener">app password</a>.
			</p>
			<div class="form">
				<label class="field">
					<span class="field-label">Handle or DID</span>
					<input
						type="text"
						bind:value={handle}
						placeholder="you.bsky.social or a DID"
						autocomplete="username"
						spellcheck="false"
					/>
				</label>

				<label class="field">
					<span class="field-label">App password</span>
					<div class="password-wrap">
						<input
							type={showPassword ? 'text' : 'password'}
							bind:value={password}
							placeholder="xxxx-xxxx-xxxx-xxxx"
							autocomplete="current-password"
						/>
						<button
							class="pw-toggle"
							onclick={() => (showPassword = !showPassword)}
							type="button"
							aria-label={showPassword ? 'Hide password' : 'Show password'}
						>
							{#if showPassword}<EyeOff size={14} />{:else}<Eye size={14} />{/if}
						</button>
					</div>
				</label>

				<button
					class="expand-btn"
					onclick={() => (showAdvanced = !showAdvanced)}
					type="button"
				>
					{showAdvanced ? '▾' : '▸'} Advanced options
				</button>

				{#if showAdvanced}
					<label class="field">
						<span class="field-label">PDS URL override <span class="badge">optional</span></span>
						<input
							type="url"
							bind:value={pdsOverride}
							placeholder="https://your.pds.example"
							spellcheck="false"
						/>
						<span class="field-hint">
							Skip Slingshot identity resolution and connect directly to your PDS.
						</span>
					</label>
				{/if}

				{#if authError}
					<div class="alert alert-error">{authError}</div>
				{/if}

				{#if savedCreds}
					<div class="alert alert-info">
						Saved credentials found for <strong>{savedCreds.handle}</strong>. The password is pre-filled.
					</div>
				{/if}

				<label class="field checkbox-field">
					<input type="checkbox" bind:checked={rememberMe} />
					<span class="field-label">Remember app password (stored locally, 7-day expiry)</span>
				</label>

				<button
					class="btn-primary"
					onclick={doAuth}
					disabled={authLoading || !handle || !password}
				>
					{#if authLoading}<span class="spinner"></span> Signing in…{:else}Sign in <ArrowRight size={13} />{/if}
				</button>
			</div>
		{/snippet}
	</SignInForm>
</StepCard>

<style>
	/* ── Tabs ─────────────────────────────────────────────────────────────────── */
	/* ── OAuth note ───────────────────────────────────────────────────────────── */
	/* ── Password field ───────────────────────────────────────────────────────── */
	.pw-toggle {
		position: absolute;
		right: 0.75rem;
		top: 50%;
		transform: translateY(-50%);
		background: none;
		border: none;
		color: var(--muted);
		cursor: pointer;
		display: flex;
		align-items: center;
		padding: 0;
	}

	.pw-toggle:hover { color: var(--text); }

	/* ── Checkbox field ───────────────────────────────────────────────────────── */
	.checkbox-field {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0.75rem 0;
		cursor: pointer;
	}

	.checkbox-field input[type="checkbox"] {
		accent-color: var(--accent);
		width: 16px;
		height: 16px;
		margin: 0;
		flex-shrink: 0;
	}

	.checkbox-field .field-label {
		font-size: 0.8rem;
		color: var(--muted);
		margin: 0;
	}
</style>
