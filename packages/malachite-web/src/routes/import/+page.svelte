<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { CliNote, StepIndicator, SupportSection, createRetryFlag, guardRun } from '@ewanc26/landing-ui';
	import { ArrowLeft, ExternalLink } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { Client } from '@atproto/lex';

	import { initOAuth } from '#lib/core/oauth.js';
	import { modeNeeds, stepLabelsFor } from '#lib/modes.js';
	import { runImport, type PublishProgress, type PermitWaitInfo } from '#lib/core/import.js';
	import {
		saveImportState,
		loadImportState,
		clearImportState,
		importFingerprint
	} from '#lib/core/web-cache.js';
	import type { ImportMode, LogEntry } from '#lib/types.js';

	import ModeStep from '#lib/components/steps/ModeStep.svelte';
	import AuthStep from '#lib/components/steps/AuthStep.svelte';
	import FilesStep from '#lib/components/steps/FilesStep.svelte';
	import OptionsStep from '#lib/components/steps/OptionsStep.svelte';
	import RunStep from '#lib/components/steps/RunStep.svelte';

	// ─── persistence keys ────────────────────────────────────────────────────────

	const KEY_MODE = 'malachite:mode';
	const KEY_STEP = 'malachite:step';

	// ─── wizard state ────────────────────────────────────────────────────────────
	// Read synchronously from sessionStorage — safe because ssr = false.
	// This eliminates FOUC: the component renders immediately into the right step.

	const _initMode = sessionStorage.getItem(KEY_MODE) as ImportMode | null;
	const _initStep = Number(sessionStorage.getItem(KEY_STEP)) || 0;

	let step = $state(_initStep);
	let prevStep = $state(_initStep);
	let mode = $state<ImportMode | null>(_initMode);

	let agent = $state<Client | null>(null);
	let lastfmFiles = $state<File[]>([]);
	let spotifyFiles = $state<File[]>([]);
	let appleFiles = $state<File[]>([]);
	let youtubeFiles = $state<File[]>([]);
	let listenbrainzFiles = $state<File[]>([]);

	let dryRun = $state(false);
	let reverseOrder = $state(false);
	let fresh = $state(false);
	let enrichFromMusicBrainz = $state(false);
	let dangerZone = $state(false);
	let stopAtMargin = $state(false);
	let rocksky = $state(false);
	let songsOnly = $state(false);

	let isRunning = $state(false);
	// Plain variable (not $state) — only ever read inside the isCancelled() closure.
	// Using $state here caused stale reads: Svelte batches signal updates to the next
	// microtask, but isCancelled() can be polled synchronously before that flush.
	let cancelled = false;
	// Separate reactive flag purely for UI feedback (shows 'Stopping…').
	let stopping = $state(false);
	let logs = $state<LogEntry[]>([]);
	let progress = $state<PublishProgress | null>(null);
	let waiting = $state<PermitWaitInfo | null>(null);
	const retry = createRetryFlag();

	$effect(() => {
		if (isRunning) return guardRun();
	});
	let result = $state<{ success: number; errors: number; cancelled: boolean } | null>(null);
	let importError = $state<string | null>(null);

	// ─── resume state ────────────────────────────────────────────────────────────
	type SavedState = {
		mode: ImportMode;
		recordsProcessed: number;
		totalRecords: number;
		timestamp: number;
		fingerprint: string;
	};
	let savedImportState = $state<SavedState | null>(null);

	// ─── derived ─────────────────────────────────────────────────────────────────

	let needs = $derived(modeNeeds(mode));
	let goingForward = $derived(step >= prevStep);
	let stepLabels = $derived(stepLabelsFor(mode));
	// The maintenance modes have no Files step, so later steps sit one earlier.
	let stepIndex = $derived(!needs.files && step >= 3 ? step - 1 : step);

	// ─── navigation ──────────────────────────────────────────────────────────────

	function goTo(n: number) {
		prevStep = step;
		step = n;
		sessionStorage.setItem(KEY_STEP, String(n));
	}

	function setMode(m: ImportMode | null) {
		mode = m;
		if (m) sessionStorage.setItem(KEY_MODE, m);
		else sessionStorage.removeItem(KEY_MODE);
	}

	function handleSelectMode(m: ImportMode) {
		setMode(m);
		goTo(1);
	}

	function handleBack() {
		if (step === 3 && (mode === 'deduplicate' || mode === 'polish' || mode === 'cleanup')) {
			goTo(1);
			return;
		}
		goTo(Math.max(0, step - 1));
	}

	function handleAuth(a: Client) {
		agent = a;
		goTo(needs.files ? 2 : 3);
	}

	// ─── import ──────────────────────────────────────────────────────────────────

	function addLog(level: LogEntry['level'], message: string) {
		logs = [...logs, { level, message, timestamp: Date.now() }];
	}

	async function handleStartImport() {
		if (!agent || !mode) return;
		if (dangerZone && !dryRun && !window.confirm('Danger Zone may rate-limit every user on this PDS. Continue only if you control the PDS?')) return;
		isRunning = true;
		cancelled = false;
		waiting = null;
		retry.clear();
		stopping = false;
		logs = [];
		importError = null;
		result = null;

		// Resume only the import the saved progress belongs to: the same mode,
		// options and files. A dry run never reads or writes progress.
		const fingerprint = importFingerprint(
			mode,
			{ reverseOrder, songsOnly },
			[...lastfmFiles, ...spotifyFiles, ...appleFiles, ...youtubeFiles, ...listenbrainzFiles]
		);
		const saved = dryRun ? null : loadImportState();
		let startIndex = 0;
		if (saved && saved.mode === mode && saved.fingerprint === fingerprint) {
			startIndex = saved.recordsProcessed;
		} else if (saved && !dryRun) {
			addLog('warn', 'The saved progress was for a different import, so this one starts from the beginning.');
		}

		goTo(4);
		try {
			result = await runImport(
				agent,
				mode,
				lastfmFiles,
				spotifyFiles,
				appleFiles,
				youtubeFiles,
				listenbrainzFiles,
				{ dryRun, reverseOrder, fresh, enrichFromMusicBrainz, dangerZone, stopAtMargin: stopAtMargin && mode !== 'polish', rocksky, songsOnly },
				{
					onLog: addLog,
					onProgress: (p) => {
						progress = p;
						// Persist progress so an interrupted import can resume after the tab closes.
						if (mode && !dryRun) {
							saveImportState({
								mode,
								recordsProcessed: p.recordsProcessed,
								totalRecords: p.totalRecords,
								timestamp: Date.now(),
								fingerprint
							});
						}
					},
					isCancelled: () => cancelled,
					onWaiting: (w) => { waiting = w; },
					retryNow: retry.consume
				},
				startIndex
			);
			// A finished real import clears its progress. A stopped one keeps it so
			// the next visit can resume; a dry run never touches it.
			if (!dryRun && !result.cancelled) clearImportState();
			savedImportState = null;

			const n = result.success.toLocaleString();
			if (mode === 'polish') {
				if (result.cancelled) addLog('warn', `Stopped. ${n} legacy scrobble(s) migrated.`);
				else if (dryRun)
					addLog('success', `Dry run complete — ${n} legacy scrobble(s) would be migrated.`);
				else {
					addLog('success', `Polish complete! ${n} legacy scrobble(s) migrated.`);
					if (result.errors > 0) addLog('warn', `${result.errors} record(s) failed.`);
				}
			} else if (mode === 'deduplicate') {
				if (result.cancelled) addLog('warn', `Stopped. ${n} duplicate(s) removed.`);
				else if (dryRun)
					addLog('success', `Dry run complete — ${n} duplicate(s) would be removed.`);
				else addLog('success', `Done! ${n} duplicate(s) removed.`);
			} else if (mode === 'cleanup') {
				if (result.cancelled) addLog('warn', `Stopped. ${n} artist name(s) fixed.`);
				else if (dryRun)
					addLog('success', `Dry run complete — ${n} artist name(s) would be fixed.`);
				else {
					addLog('success', `Cleanup complete! ${n} artist name(s) fixed.`);
					if (result.errors > 0) addLog('warn', `${result.errors} record(s) failed.`);
				}
			} else {
				if (result.cancelled) addLog('warn', `Stopped. ${n} record(s) published.`);
				else if (dryRun) addLog('success', `Dry run complete — ${n} record(s) would be imported.`);
				else {
					addLog('success', `Import complete! ${n} record(s) published.`);
					if (result.errors > 0) addLog('warn', `${result.errors} record(s) failed.`);
				}
			}
		} catch (err: any) {
			importError = err.message ?? 'An unexpected error occurred';
			addLog('error', `Fatal: ${importError}`);
		} finally {
			isRunning = false;
			stopping = false;
		}
	}

	// ─── resume ──────────────────────────────────────────────────────────────────

	/** User clicked "Resume" on the saved-state banner. */
	function handleResume() {
		const s = savedImportState;
		if (!s) return;
		mode = s.mode;
		if (mode) sessionStorage.setItem(KEY_MODE, mode);
		savedImportState = null; // hide banner
		goTo(modeNeeds(mode).files ? 2 : 3);
	}

	/** User clicked "Start fresh" on the saved-state banner. */
	function handleStartFresh() {
		clearImportState();
		savedImportState = null;
	}

	// ─── OAuth callback ────────────────────────────────────────────────────────

	onMount(async () => {
		// If the URL contains an OAuth callback (?code=…&state=…), init() processes
		// it and returns the new session. If a session was already stored from a
		// previous visit it also comes back here.
		try {
			const oauthAgent = await initOAuth();
			if (oauthAgent) {
				agent = oauthAgent;
				// mode is already restored synchronously from sessionStorage above.
				goTo(modeNeeds(mode).files ? 2 : 3);
			}
		} catch (err: any) {
			console.error('OAuth init error:', err);
		}

		// Check for saved import progress (tab-close recovery).
		const saved = loadImportState();
		if (saved && !result && !isRunning) {
			savedImportState = saved;
		}
	});

	function handleReset() {
		setMode(null);
		goTo(0);
		agent = null;
		lastfmFiles = [];
		spotifyFiles = [];
		appleFiles = [];
		youtubeFiles = [];
		listenbrainzFiles = [];
		dryRun = false;
		reverseOrder = false;
		fresh = false;
		stopAtMargin = false;
		dangerZone = false;
		enrichFromMusicBrainz = false;
		rocksky = false;
		songsOnly = false;
		logs = [];
		progress = null;
		result = null;
		importError = null;
		cancelled = false;
		stopping = false;
	}
</script>

<svelte:head>
	<title>Malachite — Import to Teal</title>
	<meta
		name="description"
		content="Import your music listening history into Teal on ATProto. Choose a mode, sign in, upload your export, and import."
	/>
	<link rel="canonical" href="https://croft.click/malachite/import" />
	<meta name="robots" content="noindex" />

	<!-- Open Graph -->
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://croft.click/malachite/import" />
	<meta property="og:title" content="Malachite — Import to Teal" />
	<meta
		property="og:description"
		content="Import your music listening history into Teal on ATProto. Choose a mode, sign in, upload your export, and import."
	/>

	<!-- Twitter / X card -->
	<meta name="twitter:card" content="summary" />
	<meta name="twitter:title" content="Malachite — Import to Teal" />
	<meta
		name="twitter:description"
		content="Import your music listening history into Teal on ATProto. Choose a mode, sign in, upload your export, and import."
	/>
</svelte:head>

<main>
	<header>
		<img src={asset('logo/Malachite.svg')} alt="Malachite" width={48} height={48} class="logo-img" />
		<p class="tagline">
			Import Last.fm &amp; Spotify history to Teal — own your listening data, not the platforms'
		</p>
		{#if agent}
			<button class="btn-secondary" onclick={handleReset}>Sign out</button>
		{/if}
	</header>

	<CliNote
		tool="Malachite"
		command="npx @ewanc26/malachite"
		reason="For large listening histories, the command-line version handles the volume better and can resume where it stopped."
	/>

	{#if savedImportState}
		<div class="resume-banner" in:fly={{ y: -20, duration: 300, easing: cubicOut }}>
			<div class="resume-banner-body">
				<p class="resume-title">Previous import in progress</p>
				<p class="resume-detail">
					You had imported
					<strong>{savedImportState.recordsProcessed.toLocaleString()}</strong>
					of
					<strong>{savedImportState.totalRecords.toLocaleString()}</strong>
					records ({(
						(savedImportState.recordsProcessed / savedImportState.totalRecords) *
						100
					).toFixed(1)}%).
				</p>
				<p class="resume-detail">
					To pick up where you left off, re-upload your export files and resume.
				</p>
				<div class="resume-actions">
					<button class="btn-primary" onclick={handleResume}>Resume import</button>
					<button class="btn-secondary" onclick={handleStartFresh}>Start fresh</button>
				</div>
			</div>
		</div>
	{/if}

	<StepIndicator steps={stepLabels} current={stepIndex} />

	<div class="step-viewport">
		{#key step}
			<div
				class="step-slide"
				in:fly={{ x: goingForward ? 40 : -40, duration: 280, easing: cubicOut }}
				out:fly={{ x: goingForward ? -40 : 40, duration: 200, easing: cubicOut }}
			>
				{#if step === 0}
					<ModeStep onselect={handleSelectMode} />
				{:else if step === 1}
					<AuthStep onauth={handleAuth} onback={handleBack} />
				{:else if step === 2}
					<FilesStep
						bind:lastfmFiles
						bind:spotifyFiles
						bind:appleFiles
						bind:youtubeFiles
						bind:listenbrainzFiles
						{needs}
						oncontinue={() => goTo(3)}
						onback={handleBack}
					/>
				{:else if step === 3}
					<OptionsStep
						{mode}
						bind:dryRun
						bind:reverseOrder
						bind:fresh
					bind:enrichFromMusicBrainz
											bind:dangerZone
						bind:stopAtMargin
						bind:rocksky
						bind:songsOnly
						onstartimport={handleStartImport}
						onback={handleBack}
					/>
				{:else if step === 4}
					<RunStep
						{isRunning}
						{stopping}
						{mode}
						{dryRun}
						{logs}
						{progress}
						{waiting}
						onretry={retry.request}
						{result}
						{importError}
						oncancel={() => {
							cancelled = true;
							stopping = true;
						}}
						onreset={handleReset}
					/>
				{/if}
			</div>
		{/key}
	</div>
	<div class="support-cta">
		<SupportSection
			name="Malachite"
			githubUrl="https://github.com/ewanc26/pkgs/tree/main/packages/malachite"
		/>
	</div>
	<footer>
		<a href={resolve('/')} class="inline-flex items-center gap-1"><ArrowLeft size={13} /> Home</a>
		<span class="sep">·</span>
		<a href={resolve('/about')}>About &amp; privacy</a>
		<span class="sep">·</span>
		<a
			href="https://github.com/ewanc26/pkgs/tree/main/packages/malachite"
			target="_blank"
			rel="noopener"
			class="inline-flex items-center gap-1"><ExternalLink size={12} /> GitHub</a
		>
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
		margin-bottom: 2.5rem;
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
		outline-offset: 3px;
		border-radius: 3px;
	}
	.sep {
		margin: 0 0.4rem;
	}

	/* ─── Resume banner ─────────────────────────────────────────── */
	.resume-banner {
		background: linear-gradient(180deg, var(--accent-glow), var(--surface));
		border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
		border-radius: 14px;
		margin-bottom: 1.5rem;
		overflow: hidden;
	}

	.resume-banner-body {
		padding: 1rem 1.25rem;
	}

	.resume-title {
		font-weight: 600;
		font-size: 0.95rem;
		margin: 0 0 0.35rem;
		color: var(--accent);
	}

	.resume-detail {
		font-size: 0.825rem;
		color: var(--muted);
		margin: 0 0 0.25rem;
		line-height: 1.5;
	}

	.resume-actions {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}
</style>
