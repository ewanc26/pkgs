<script lang="ts">
	import { Lock, ShieldCheck } from '@lucide/svelte';
	import { TOOLS, type ToolId } from '../config/tools';
	import type { DesktopSession } from '../oauth/client';

	let {
		onselect,
		session
	}: {
		onselect: (id: ToolId) => void;
		session: DesktopSession | null;
	} = $props();

	function choose(id: ToolId): void {
		onselect(id);
	}
</script>

<section class="home" aria-labelledby="home-heading">
	<div class="home-head">
		<p class="eyebrow">Local tools for your AT Protocol data</p>
		<h1 id="home-heading">Choose a tool</h1>
		<p class="home-lede">
			Each tool runs on this computer. Tools that write to your account share one sign-in.
		</p>
		{#if session}
			<p class="home-account" role="status">
				Signed in as <strong>{session.handle ? `@${session.handle}` : session.did}</strong>.
			</p>
		{:else}
			<p class="home-account">
				Malachite and Geode ask you to sign in. Bismuth, Tourmaline and Jasper do not. Nothing is
				sent anywhere until you start.
			</p>
		{/if}
	</div>

	<div class="tool-grid">
		{#each TOOLS as tool (tool.id)}
			<button
				type="button"
				class="tool-card"
				class:planned={!tool.included}
				style={`--tool-accent: ${tool.accent}`}
				onclick={() => choose(tool.id)}
				disabled={!tool.included}
				aria-disabled={!tool.included}
			>
				<span class="tool-icon-wrap">
					<img src={tool.icon} alt="" width="36" height="36" />
				</span>
				<span class="tool-copy">
					<span class="tool-title-row">
						<span class="tool-name">{tool.name}</span>
						{#if !tool.included}
							<span class="tool-badge"><Lock size={11} aria-hidden="true" /> Phase 2</span>
						{/if}
					</span>
					<span class="tool-heading">{tool.heading}</span>
					<span class="tool-desc">{tool.description}</span>
					{#if !tool.included}
						<span class="tool-coming">Not in the desktop app yet.</span>
					{/if}
				</span>
			</button>
		{/each}
	</div>

	<div class="panel privacy-panel">
		<div class="privacy-icon">
			<ShieldCheck size={22} aria-hidden="true" />
		</div>
		<div>
			<h2 class="section-title">Private by design</h2>
			<p class="section-sub">
				Everything runs locally on this computer. There is no analytics, no tracking and no server
				storage of your exports or logs. Your sign-in tokens live in your operating system's
				keychain, never in plain files. The only network requests go directly to your own server and
				the services the tools use.
			</p>
		</div>
	</div>

	<p class="phase-note">
		This is an unsigned, unnotarised preview that does not update itself. Malachite, Geode, Bismuth
		and Tourmaline are included, and Jasper can preview an export; the rest is not in the app yet.
	</p>
</section>

<style>
	.home {
		max-width: 68rem;
		margin: 0 auto;
		padding: 1rem 1.5rem 3rem;
	}
	.home-head {
		max-width: 42rem;
		margin-bottom: 1.75rem;
	}
	.home-head h1 {
		margin: 0 0 0.6rem;
		font-size: clamp(1.9rem, 3vw, 2.6rem);
		line-height: 1.08;
		letter-spacing: -0.035em;
		font-weight: 600;
	}
	.home-lede {
		margin: 0 0 0.75rem;
		color: var(--muted);
		font-size: 0.98rem;
		line-height: 1.65;
	}
	.home-account {
		margin: 0;
		font-size: 0.82rem;
		color: var(--muted);
	}
	.home-account strong {
		color: var(--accent-bright);
		font-weight: 500;
	}
	.tool-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(17.5rem, 1fr));
		gap: 0.9rem;
		margin-bottom: 1.5rem;
	}
	.tool-card {
		display: flex;
		align-items: flex-start;
		gap: 0.9rem;
		width: 100%;
		text-align: left;
		padding: 1.1rem;
		border-radius: 14px;
		border: 1px solid var(--border);
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		color: var(--text);
		cursor: pointer;
		font: inherit;
		transition:
			border-color 0.2s ease,
			transform 0.2s ease,
			box-shadow 0.2s ease;
	}
	.tool-card:hover:not(:disabled),
	.tool-card:focus-visible {
		border-color: color-mix(in srgb, var(--tool-accent, var(--accent)) 60%, var(--border));
		transform: translateY(-1px);
		box-shadow: 0 16px 34px -24px
			color-mix(in srgb, var(--tool-accent, var(--accent)) 60%, transparent);
		text-decoration: none;
	}
	.tool-card.planned {
		cursor: default;
		opacity: 0.68;
	}
	.tool-icon-wrap {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		flex-shrink: 0;
		border-radius: 12px;
		background: color-mix(in srgb, var(--tool-accent, var(--accent)) 14%, var(--surface));
		border: 1px solid color-mix(in srgb, var(--tool-accent, var(--accent)) 28%, var(--border));
	}
	.tool-copy {
		display: flex;
		flex-direction: column;
		gap: 0.22rem;
		min-width: 0;
	}
	.tool-title-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.tool-name {
		font-size: 1rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.tool-badge {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.1rem 0.4rem;
		border-radius: 4px;
		border: 1px solid var(--border);
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.6rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.tool-heading {
		font-size: 0.78rem;
		color: var(--tool-accent, var(--accent));
		font-family: 'JetBrains Mono', monospace;
		letter-spacing: 0.02em;
	}
	.tool-desc {
		font-size: 0.82rem;
		line-height: 1.5;
		color: var(--muted);
	}
	.tool-coming {
		margin-top: 0.15rem;
		font-size: 0.74rem;
		color: var(--text-dim);
	}
	.privacy-panel {
		display: flex;
		gap: 1rem;
		padding: 1.4rem 1.5rem;
		align-items: flex-start;
	}
	.privacy-icon {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 10px;
		background: var(--accent-glow);
		color: var(--accent-bright);
		flex-shrink: 0;
	}
	.privacy-panel .section-sub {
		margin: 0;
		max-width: 58rem;
		line-height: 1.6;
	}
	.phase-note {
		margin: 1rem 0 0;
		font-size: 0.78rem;
		color: var(--muted);
		text-align: center;
	}
</style>
