<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { Client } from '@atproto/lex';
	import { PLATFORMS, type Platform, type ConvertResult, type PublishProgress } from '@ewanc26/opal';
	import { initOAuth, signInWithOAuth } from '#lib/core/oauth.js';
	import { parseExport, runImport } from '#lib/core/import.js';
	import { loadCheckpoint, saveCheckpoint, type PublishedRef } from '#lib/core/checkpoint.js';
	import { ArrowLeft, ExternalLink } from '@lucide/svelte';
	import {
		CliNote,
		FileDrop,
		OfferingPicker,
		OutcomePicker,
		RunLog,
		RunProgress,
		RunSummary,
		SignInForm,
		StepCard,
		StepIndicator,
		SupportSection,
		WaitBanner,
		createRetryFlag,
		guardRun,
		type LogEntry,
		type Outcome
	} from '@ewanc26/landing-ui';

	const STEPS = ['Platform', 'Sign in', 'Export', 'Review', 'Run'];

	// ─── persistence keys ────────────────────────────────────────────────────────

	const KEY_STEP = 'opal:step';
	const KEY_PLATFORM = 'opal:platform';

	// ─── wizard state ────────────────────────────────────────────────────────────

	const _initStep = Number(sessionStorage.getItem(KEY_STEP)) || 0;
	const _initPlatform = sessionStorage.getItem(KEY_PLATFORM) as Platform | null;

	let step = $state(_initStep);
	let prevStep = $state(_initStep);
	let platform = $state<Platform | null>(_initPlatform);

	let agent = $state<Client | null>(null);
	let handle = $state('');
	let convertResult = $state<ConvertResult | null>(null);
	let selectedPosts = $state<Set<number>>(new Set());
	let outcome = $state<Outcome>('preview');
	let dryRun = $state(false);
	let result = $state<{ success: number; errors: number; cancelled: boolean } | null>(null);

	let isRunning = $state(false);
	let cancelled = false;
	let stopping = $state(false);
	let logs = $state<LogEntry[]>([]);
	let progress = $state<PublishProgress | null>(null);
	const retry = createRetryFlag();

	$effect(() => {
		if (isRunning) return guardRun();
	});
	let importError = $state<string | null>(null);
	let authError = $state<string | null>(null);
	let signingIn = $state(false);

	// ─── derived ─────────────────────────────────────────────────────────────────

	let goingForward = $derived(step >= prevStep);

	// ─── navigation ──────────────────────────────────────────────────────────────

	function goTo(n: number) {
		prevStep = step;
		step = n;
		sessionStorage.setItem(KEY_STEP, String(n));
	}

	function setPlatform(p: Platform | null) {
		platform = p;
		if (p) sessionStorage.setItem(KEY_PLATFORM, p);
		else sessionStorage.removeItem(KEY_PLATFORM);
	}

	function handleSelectPlatform(p: Platform) {
		setPlatform(p);
		goTo(1);
	}

	function handleBack() {
		goTo(Math.max(0, step - 1));
	}

	// ─── auth ────────────────────────────────────────────────────────────────────

	async function handleSignIn(who: string) {
		authError = null;
		signingIn = true;
		try {
			await signInWithOAuth(who);
		} catch (err: any) {
			if (!err.message?.includes('redirect')) {
				authError = err.message ?? 'Sign-in failed';
			}
			signingIn = false;
		}
	}

	// ─── file parsing ───────────────────────────────────────────────────────────

	async function handleFile(file: File) {
		importError = null;
		try {
			convertResult = await parseExport(file, platform!);
			selectedPosts = new Set(convertResult.posts.map((_, i) => i));
			goTo(3);
		} catch (err: any) {
			importError = err.message ?? 'Failed to parse export file';
		}
	}

	// ─── download ────────────────────────────────────────────────────────────────

	function downloadJSON() {
		if (!convertResult) return;
		const posts = convertResult.posts.filter((_, i) => selectedPosts.has(i));
		const blob = new Blob([JSON.stringify(posts, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `opal-${platform}-${posts.length}-posts.json`;
		a.click();
		URL.revokeObjectURL(url);
	}

	// ─── import ──────────────────────────────────────────────────────────────────

	function addLog(level: string, message: string) {
		logs = [...logs, { level, message, timestamp: Date.now() }];
	}

	function handleContinue() {
		if (outcome === 'file') return downloadJSON();
		dryRun = outcome === 'preview';
		return handleStartImport();
	}

	async function handleStartImport() {
		if (!agent || !convertResult) return;
		result = null;
		isRunning = true;
		cancelled = false;
		stopping = false;
		logs = [];
		progress = null;
		importError = null;
		retry.clear();
		goTo(4);

		const postsToImport = convertResult.posts.filter((_, i) => selectedPosts.has(i));
		const did = agent.assertDid ?? '';

		// A real run resumes from its checkpoint, and saves each batch it publishes.
		// A dry run publishes nothing, so it neither reads nor writes one.
		const published = new Map<string, PublishedRef>(dryRun ? [] : loadCheckpoint(did, postsToImport));
		if (published.size > 0) {
			addLog('info', `Resuming: ${published.size.toLocaleString()} post(s) were already published by an earlier run.`);
		}

		try {
			result = await runImport(
				agent,
				postsToImport,
				dryRun,
				{
					onLog: addLog,
					onProgress: (p) => { progress = p; },
					isCancelled: () => cancelled,
					retryNow: retry.consume,
					alreadyPublished: published,
					onPublished: (batch) => {
						for (const { originalId, uri, cid } of batch) published.set(originalId, { uri, cid });
						if (!dryRun && !saveCheckpoint(did, postsToImport, published)) {
							addLog('warn', 'Could not save progress in this browser. A reload will start this import again.');
						}
					},
				},
			);

			const n = result.success.toLocaleString();
			if (result.cancelled) addLog('warn', `Stopped. ${n} post(s) published.`);
			else if (dryRun) {
				addLog('success', `Dry run complete — ${n} post(s) would be published.`);
			} else {
				addLog('success', `Import complete! ${n} post(s) published.`);
				if (result.errors > 0) addLog('warn', `${result.errors} post(s) failed.`);
			}
		} catch (err: any) {
			result = null;
			importError = err.message ?? 'An unexpected error occurred';
			addLog('error', `Fatal: ${importError}`);
		} finally {
			isRunning = false;
			stopping = false;
		}
	}

	// ─── OAuth callback ────────────────────────────────────────────────────────

	onMount(async () => {
		try {
			const oauthAgent = await initOAuth();
			if (oauthAgent) {
				agent = oauthAgent;
				goTo(platform ? 2 : 1);
			}
		} catch (err: any) {
			console.error('OAuth init error:', err);
		}
	});

	function handleReset() {
		setPlatform(null);
		goTo(0);
		agent = null;
		handle = '';
		convertResult = null;
		selectedPosts = new Set();
		dryRun = false;
		outcome = 'preview';
		result = null;
		logs = [];
		progress = null;
		importError = null;
		authError = null;
		cancelled = false;
		stopping = false;
	}
</script>

<svelte:head>
	<title>Opal — Convert to Bluesky</title>
	<meta
		name="description"
		content="Convert your microblog posts from Twitter, Mastodon, Threads, and Nostr to AT Protocol Bluesky posts."
	/>
	<link rel="canonical" href="https://croft.click/opal/import" />
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<header>
		<img src={asset('logo/Opal.svg')} alt="Opal" width={48} height={48} class="logo-img" />
		<p class="tagline">
			Convert microblog posts to Bluesky — own your words, not the platforms'
		</p>
		{#if agent}
			<button class="btn-secondary" onclick={handleReset}>Sign out</button>
		{/if}
	</header>

	<CliNote tool="Opal" command="npx @ewanc26/opal" />

	<StepIndicator steps={STEPS} current={step} />

	<div class="step-viewport">
		{#key step}
			<div
				class="step-slide"
				in:fly={{ x: goingForward ? 40 : -40, duration: 280, easing: cubicOut }}
				out:fly={{ x: goingForward ? -40 : 40, duration: 200, easing: cubicOut }}
			>
				{#if step === 0}
					<StepCard eyebrow="01 · Platform" title="Choose a platform" description="Where are your posts coming from?">
						<OfferingPicker offerings={PLATFORMS} selected={platform} onselect={handleSelectPlatform} />
					</StepCard>
				{:else if step === 1}
					<StepCard eyebrow="02 · Sign in" title="Sign in to ATProto" onback={handleBack}>
						<SignInForm tool="Opal" bind:handle loading={signingIn} error={authError} onsubmit={handleSignIn} />
					</StepCard>
				{:else if step === 2}
					<StepCard
						eyebrow="03 · Export"
						title="Add your export"
						description={`Use ${PLATFORMS.find((p) => p.value === platform)?.hint ?? 'your export file'}.`}
						onback={handleBack}
					>
						<FileDrop
							label={`${PLATFORMS.find((p) => p.value === platform)?.label ?? 'Export'} file`}
							accept=".json,.js,.csv"
							onchange={(files) => files[0] && handleFile(files[0])}
						/>
						{#if importError}<div class="alert alert-error step-alert" role="alert">{importError}</div>{/if}
					</StepCard>
				{:else if step === 3}
					<StepCard eyebrow="04 · Review" title="Review posts" onback={handleBack}>
						{#if convertResult}
							<p class="section-sub">
								{convertResult.posts.length} posts found, {convertResult.skipped} skipped{#if convertResult.errors.length > 0}, {convertResult.errors.length} could not be read{/if}.
							</p>
							<div class="post-list">
								{#each convertResult.posts.slice(0, 20) as post, i}
									<label class="post-item">
										<input
											type="checkbox"
											checked={selectedPosts.has(i)}
											onchange={() => {
												const next = new Set(selectedPosts);
												if (next.has(i)) next.delete(i);
												else next.add(i);
												selectedPosts = next;
											}}
										/>
										<span class="post-text">{post.text.slice(0, 100)}{post.text.length > 100 ? '…' : ''}</span>
										<span class="post-date">{post.createdAt.slice(0, 10)}</span>
									</label>
								{/each}
								{#if convertResult.posts.length > 20}
									<p class="muted">…and {convertResult.posts.length - 20} more</p>
								{/if}
							</div>
						{/if}
						<OutcomePicker target="Bluesky" bind:value={outcome} />
						{#snippet actions()}
							<button class="btn-primary" onclick={handleContinue} disabled={selectedPosts.size === 0}>
								{outcome === 'file' ? 'Download' : outcome === 'preview' ? 'Preview' : 'Publish'} {selectedPosts.size} posts
							</button>
						{/snippet}
					</StepCard>
				{:else if step === 4}
					<StepCard
						eyebrow="05 · Run"
						title={isRunning ? (stopping ? 'Stopping…' : dryRun ? 'Previewing…' : 'Publishing…') : importError ? 'Something went wrong' : result?.cancelled ? 'Stopped' : 'Done'}
					>
						{#if isRunning && !stopping && progress?.waiting}
							<WaitBanner waiting={progress.waiting} onretry={retry.request} />
						{/if}
						{#if progress && isRunning}
							<RunProgress done={progress.recordsProcessed} total={progress.totalRecords} unit="posts" />
						{/if}
						<RunLog entries={logs} />
						{#if !isRunning && (result || importError)}
							<RunSummary
								tone={importError ? 'error' : result?.cancelled ? 'warn' : 'success'}
								title={importError ? 'Error' : result?.cancelled ? 'Stopped' : dryRun ? 'Preview complete' : 'Done'}
								onreset={handleReset}
							>
								{#if importError}
									{importError}
								{:else if result}
									{result.success.toLocaleString()} post(s) {dryRun ? 'would be published' : 'published'}{#if result.errors > 0}; {result.errors} failed{/if}.
								{/if}
							</RunSummary>
						{/if}
						{#snippet actions()}
							{#if isRunning}
								<button
									class="btn-cancel"
									onclick={() => {
										cancelled = true;
										stopping = true;
									}}
									disabled={stopping}
								>
									{stopping ? 'Stopping…' : 'Stop'}
								</button>
							{/if}
						{/snippet}
					</StepCard>
				{/if}
			</div>
		{/key}
	</div>
	<div class="support-cta">
		<SupportSection name="Opal" githubUrl="https://github.com/ewanc26/pkgs/tree/main/packages/opal" />
	</div>

	<footer>
		<a href={resolve('/')} class="inline-flex items-center gap-1"><ArrowLeft size={13} /> Home</a>
		<span class="sep">·</span>
		<a href={resolve('/about')}>About &amp; privacy</a>
		<span class="sep">·</span>
		<a href="https://github.com/ewanc26/pkgs/tree/main/packages/opal" target="_blank" rel="noopener" class="inline-flex items-center gap-1"><ExternalLink size={13} /> GitHub</a>
	</footer>
</main>

<style>
	main {
		max-width: 680px;
		margin: 0 auto;
		padding: 2.5rem 1.5rem 5rem;
		min-height: 100vh;
	}

	header {
		margin-bottom: 2rem;
		text-align: center;
	}

	.logo-img {
		display: block;
		margin: 0 auto 0.5rem;
	}

	.tagline {
		color: var(--muted);
		font-size: 0.875rem;
		margin: 0;
	}

	.step-viewport {
		display: grid;
		overflow: hidden;
	}
	.step-slide {
		grid-area: 1 / 1;
		min-width: 0;
	}

	.step-alert {
		margin-top: 1rem;
	}

	.post-list {
		max-height: 400px;
		overflow-y: auto;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--surface);
		margin-bottom: 1.25rem;
	}

	.post-item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--border);
		font-size: 0.85rem;
	}

	.post-item:last-child {
		border-bottom: none;
	}

	.post-item input {
		accent-color: var(--accent);
	}

	.post-text {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.post-date {
		color: var(--muted);
		font-family: var(--font-mono, monospace);
		font-size: 0.7rem;
		letter-spacing: 0.04em;
		white-space: nowrap;
	}

	.muted {
		color: var(--muted);
		font-size: 0.8rem;
		padding: 0.5rem 0.75rem;
		margin: 0;
	}

	footer {
		text-align: center;
		font-size: 0.78rem;
		color: var(--muted);
		margin-top: 2rem;
	}

	.support-cta {
		margin-top: 4rem;
	}

	footer a {
		color: var(--muted);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	footer a:hover {
		color: var(--accent);
	}
	footer a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.sep {
		margin: 0 0.4rem;
	}

	@media (max-width: 480px) {
		main {
			padding: 2rem 1rem 4rem;
		}

		.post-item {
			font-size: 0.8rem;
		}
	}
</style>
