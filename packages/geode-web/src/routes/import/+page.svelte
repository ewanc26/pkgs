<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { Client } from '@atproto/lex';
	import {
		checkPackName,
		packNameFor,
		planImport,
		summarisePlan,
		type EmojiAction,
		type EmojiArchive,
		type ExistingState,
		type ImportResult
	} from '@ewanc26/geode';
	import { ArrowLeft, ExternalLink } from '@lucide/svelte';
	import {
		CliNote,
		FileDrop,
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
		type Outcome,
		type QuotaWait
	} from '@ewanc26/landing-ui';
	import { initOAuth, signInWithOAuth } from '#lib/core/oauth.js';
	import { didOf, readExisting, readZip, runPlan } from '#lib/core/import.js';

	const STEPS = ['Sign in', 'ZIP', 'Review', 'Import'];
	const GITHUB = 'https://github.com/ewanc26/pkgs/tree/main/packages/geode';
	const MAX_DESCRIPTION = 300;

	const ACTION_LABEL: Record<EmojiAction, string> = {
		create: 'New',
		keep: 'Already there',
		replace: 'Replaces yours',
		conflict: 'Name taken'
	};

	// ─── wizard state ────────────────────────────────────────────────────────────

	let step = $state(0);
	let prevStep = $state(0);
	let goingForward = $derived(step >= prevStep);

	let client = $state<Client | null>(null);
	let handle = $state('');
	let signingIn = $state(false);
	let authError = $state<string | null>(null);

	let zipFile = $state<File | null>(null);
	let archive = $state<EmojiArchive | null>(null);
	let existing = $state<ExistingState | null>(null);
	let reading = $state(false);
	let readError = $state<string | null>(null);

	let packName = $state('');
	let description = $state('');
	let prefix = $state('');
	let appliedPrefix = $state('');
	let overwrite = $state(false);
	let outcome = $state<Outcome>('publish');

	let isRunning = $state(false);
	let stopping = $state(false);
	let cancelled = false;
	let dryRun = $state(false);
	let logs = $state<LogEntry[]>([]);
	let progress = $state<{ done: number; total: number } | null>(null);
	let waiting = $state<QuotaWait | null>(null);
	let result = $state<ImportResult | null>(null);
	let runError = $state<string | null>(null);
	const retry = createRetryFlag();

	$effect(() => {
		if (isRunning) return guardRun();
	});

	// ─── derived plan ────────────────────────────────────────────────────────────

	const packNameError = $derived.by(() => {
		try {
			checkPackName(packName);
			return null;
		} catch (err) {
			return (err as Error).message;
		}
	});
	const descriptionError = $derived(
		[...new Intl.Segmenter().segment(description.trim())].length > MAX_DESCRIPTION
			? `Keep the description to ${MAX_DESCRIPTION} characters.`
			: null
	);

	const plan = $derived(
		client && archive && existing && !packNameError
			? planImport(archive.emojis, existing, didOf(client), {
					packName: packName.trim(),
					description: description.trim() || undefined,
					overwrite
				})
			: null
	);
	const summary = $derived(plan ? summarisePlan(plan) : null);
	const toWrite = $derived(summary ? summary.create + summary.replace : 0);
	const nothingToDo = $derived(!summary || toWrite + summary.addToPack === 0);

	// Thumbnails for the review grid, released when the ZIP changes.
	const previews = $derived.by(() => {
		const urls = new Map<string, string>();
		for (const emoji of archive?.emojis ?? []) {
			urls.set(emoji.name, URL.createObjectURL(new Blob([emoji.bytes as BlobPart], { type: emoji.mimeType })));
		}
		return urls;
	});
	$effect(() => {
		const urls = previews;
		return () => urls.forEach((url) => URL.revokeObjectURL(url));
	});

	// ─── navigation ──────────────────────────────────────────────────────────────

	function goTo(n: number) {
		prevStep = step;
		step = n;
	}

	// ─── auth ────────────────────────────────────────────────────────────────────

	async function handleSignIn(who: string) {
		authError = null;
		signingIn = true;
		try {
			await signInWithOAuth(who);
		} catch (err: any) {
			if (!err.message?.includes('redirect')) authError = err.message ?? 'Sign-in failed';
			signingIn = false;
		}
	}

	onMount(async () => {
		try {
			const signedIn = await initOAuth();
			if (signedIn) {
				client = signedIn;
				goTo(1);
			}
		} catch (err) {
			console.error('OAuth init error:', err);
		}
	});

	// ─── ZIP ─────────────────────────────────────────────────────────────────────

	async function load(file: File, withPrefix: string) {
		if (!client) return;
		reading = true;
		readError = null;
		try {
			const [read, current] = await Promise.all([readZip(file, withPrefix), existing ?? readExisting(client)]);
			archive = read;
			existing = current;
			appliedPrefix = withPrefix;
			return true;
		} catch (err: any) {
			readError = err.message ?? 'Could not read the ZIP';
			return false;
		} finally {
			reading = false;
		}
	}

	async function handleZip(file: File | undefined) {
		if (!file) return;
		zipFile = file;
		packName = packNameFor(file.name);
		existing = null;
		if ((await load(file, prefix)) && archive) goTo(2);
	}

	function applyPrefix() {
		if (zipFile && prefix !== appliedPrefix) void load(zipFile, prefix);
	}

	// ─── run ─────────────────────────────────────────────────────────────────────

	function addLog(level: string, message: string) {
		logs = [...logs, { level, message, timestamp: Date.now() }];
	}

	async function handleRun() {
		if (!client || !plan) return;
		dryRun = outcome === 'preview';
		isRunning = true;
		stopping = false;
		cancelled = false;
		logs = [];
		progress = null;
		waiting = null;
		result = null;
		runError = null;
		retry.clear();
		goTo(3);

		try {
			result = await runPlan(client, plan, dryRun, {
				onLog: addLog,
				onProgress: (done, total) => (progress = { done, total }),
				onWait: (wait) => (waiting = wait),
				isCancelled: () => cancelled,
				retryNow: retry.consume
			});
			const written = result.created + result.replaced;
			if (result.cancelled) addLog('warn', 'Stopped. Run the same ZIP again to continue; nothing is duplicated.');
			else if (dryRun) addLog('success', `Preview: ${written} emoji would be written and ${result.added} added to “${plan.pack.name}”.`);
			else addLog('success', `Wrote ${written} emoji and added ${result.added} to “${plan.pack.name}”.`);
			if (result.failed.length) addLog('warn', `${result.failed.length} emoji failed. Run the same ZIP again to retry them.`);
		} catch (err: any) {
			runError = err.message ?? 'An unexpected error occurred';
			addLog('error', `Fatal: ${runError}`);
		} finally {
			isRunning = false;
			stopping = false;
			waiting = null;
			// What the account holds has changed; read it again before another run.
			existing = null;
		}
	}

	function startOver() {
		zipFile = null;
		archive = null;
		existing = null;
		packName = '';
		description = '';
		prefix = '';
		appliedPrefix = '';
		overwrite = false;
		outcome = 'publish';
		result = null;
		runError = null;
		logs = [];
		progress = null;
		goTo(client ? 1 : 0);
	}

	function signOut() {
		localStorage.clear();
		sessionStorage.clear();
		window.location.reload();
	}
</script>

<svelte:head>
	<title>Import — geode</title>
	<meta name="description" content="Import a ZIP of images as a Colibri Social emoji pack." />
	<link rel="canonical" href="https://croft.click/geode/import" />
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<header>
		<img src={asset('logo.svg')} alt="geode" width={48} height={48} class="logo-img" />
		<p class="tagline">Turn a ZIP of images into a Colibri Social emoji pack</p>
		{#if client}
			<button class="btn-secondary" onclick={signOut}>Sign out</button>
		{/if}
	</header>

	<CliNote
		tool="geode"
		command="npx @ewanc26/geode"
		reason="For very large packs, or to script imports, use the command-line version."
	/>

	<StepIndicator steps={STEPS} current={step} />

	<div class="step-viewport">
		{#key step}
			<div
				class="step-slide"
				in:fly={{ x: goingForward ? 40 : -40, duration: 280, easing: cubicOut }}
				out:fly={{ x: goingForward ? -40 : 40, duration: 200, easing: cubicOut }}
			>
				{#if step === 0}
					<StepCard
						eyebrow="01 · Sign in"
						title="Sign in to ATProto"
						description="Use the account you use on Colibri. The pack is written to it."
					>
						<SignInForm tool="geode" bind:handle loading={signingIn} error={authError} onsubmit={handleSignIn} />
					</StepCard>
				{:else if step === 1}
					<StepCard
						eyebrow="02 · Emoji"
						title="Add your emoji"
						description="A ZIP of PNG, WebP or GIF images of up to 128 KB each, or one image. Each becomes an emoji named after its file."
					>
						<FileDrop
							label="Emoji ZIP or image"
							accept=".zip,application/zip,.png,.apng,.gif,.webp,image/png,image/gif,image/webp"
							accepts={(file) => /\.(zip|png|apng|gif|webp)$/i.test(file.name)}
							disabled={reading}
							onchange={(files) => handleZip(files[0])}
						/>
						{#if reading}<p class="section-sub step-note">Reading your emoji…</p>{/if}
						{#if readError}<div class="alert alert-error step-alert" role="alert">{readError}</div>{/if}
					</StepCard>
				{:else if step === 2 && archive}
					<StepCard eyebrow="03 · Review" title="Review the pack" onback={() => goTo(1)}>
						<div class="form">
							<div class="field">
								<label class="field-label" for="pack-name">Pack name</label>
								<input id="pack-name" type="text" bind:value={packName} maxlength={64} />
								{#if packNameError}
									<span class="field-error">{packNameError}</span>
								{:else if plan?.pack.existingUri}
									<span class="field-hint">You already have a pack with this name; new emoji are added to it.</span>
								{/if}
							</div>
							<div class="field">
								<label class="field-label" for="pack-description">Description <span class="optional">(optional)</span></label>
								<input id="pack-description" type="text" bind:value={description} />
								{#if descriptionError}<span class="field-error">{descriptionError}</span>{/if}
							</div>
							<div class="field">
								<label class="field-label" for="prefix">Name prefix <span class="optional">(optional)</span></label>
								<input id="prefix" type="text" bind:value={prefix} placeholder="blob_" onblur={applyPrefix} onkeydown={(e) => e.key === 'Enter' && applyPrefix()} />
								<span class="field-hint">Put in front of every emoji name, e.g. to keep them apart from ones you have.</span>
							</div>
							<label class="toggle-row">
								<input type="checkbox" bind:checked={overwrite} />
								Replace emoji I already have under the same name
							</label>
						</div>

						{#if summary}
							<p class="section-sub counts">
								{archive.emojis.length} emoji in the ZIP · {summary.create} new{#if summary.keep} · {summary.keep} already there{/if}{#if summary.replace} · {summary.replace} replacing yours{/if}{#if summary.conflict} · {summary.conflict} name{summary.conflict === 1 ? '' : 's'} taken{/if}{#if archive.skipped.length} · {archive.skipped.length} skipped{/if}
							</p>
							{#if summary.conflict && !overwrite}
								<div class="alert alert-info step-alert">
									Names already used by a different image of yours are left alone. Tick “Replace” to overwrite them, or set a prefix to import them under other names.
								</div>
							{/if}
						{/if}

						{#if plan}
							<ul class="emoji-grid" aria-label="Emoji in the ZIP">
								{#each plan.emojis as entry (entry.file.name)}
									<li class="emoji-tile" data-action={entry.action} title={entry.file.path}>
										<img src={previews.get(entry.file.name)} alt="" width={40} height={40} />
										<code>:{entry.file.name}:</code>
										<span class="badge">{ACTION_LABEL[entry.action]}</span>
									</li>
								{/each}
							</ul>
						{/if}

						{#if archive.skipped.length || archive.renamed.length}
							<details class="details">
								<summary>Skipped and renamed files</summary>
								<ul class="file-notes">
									{#each archive.skipped as file}<li><code>{file.path}</code>: {file.reason}</li>{/each}
									{#each archive.renamed as file}<li><code>{file.path}</code> is <code>:{file.to}:</code>, as <code>:{file.from}:</code> was taken</li>{/each}
								</ul>
							</details>
						{/if}

						{#if reading}<p class="section-sub step-note">Reading the ZIP…</p>{/if}
						{#if readError}<div class="alert alert-error step-alert" role="alert">{readError}</div>{/if}

						<OutcomePicker target="Colibri" file={false} bind:value={outcome} />

						{#snippet actions()}
							<button
								class="btn-primary"
								onclick={handleRun}
								disabled={!plan || nothingToDo || !!descriptionError || reading || prefix !== appliedPrefix}
							>
								{#if nothingToDo && summary}
									Nothing to import
								{:else}
									{outcome === 'preview' ? 'Preview' : 'Import'} {toWrite} emoji
								{/if}
							</button>
						{/snippet}
					</StepCard>
				{:else if step === 3}
					<StepCard
						eyebrow="04 · Import"
						title={isRunning ? (stopping ? 'Stopping…' : dryRun ? 'Previewing…' : 'Importing…') : runError ? 'Something went wrong' : result?.cancelled ? 'Stopped' : 'Done'}
					>
						{#if isRunning && !stopping && waiting}
							<WaitBanner {waiting} onretry={retry.request} />
						{/if}
						{#if progress && isRunning}
							<RunProgress done={progress.done} total={progress.total} unit="emoji" />
						{/if}
						<RunLog entries={logs} />
						{#if !isRunning && (result || runError)}
							<RunSummary
								tone={runError ? 'error' : result?.cancelled || result?.failed.length ? 'warn' : 'success'}
								title={runError ? 'Error' : result?.cancelled ? 'Stopped' : dryRun ? 'Preview complete' : 'Pack imported'}
								onreset={startOver}
								resetLabel="Import another ZIP"
							>
								{#if runError}
									{runError}
								{:else if result}
									{result.created + result.replaced} emoji {dryRun ? 'would be written' : 'written'}, {result.added} added to the pack{#if result.kept}, {result.kept} already there{/if}{#if result.failed.length}; {result.failed.length} failed{/if}.
									{#if !dryRun && !result.cancelled}Find it in Colibri under Settings → My emoji packs.{/if}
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
		<SupportSection name="geode" githubUrl={GITHUB} />
	</div>

	<footer>
		<a href={resolve('/')} class="inline-flex items-center gap-1"><ArrowLeft size={13} /> Home</a>
		<span class="sep">·</span>
		<a href={resolve('/about')}>About &amp; privacy</a>
		<span class="sep">·</span>
		<a href={GITHUB} target="_blank" rel="noopener" class="inline-flex items-center gap-1"><ExternalLink size={13} /> GitHub</a>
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

	.step-alert,
	.step-note {
		margin-top: 1rem;
	}

	.optional {
		color: var(--muted);
		font-weight: 400;
	}

	.field-error {
		color: var(--error);
		font-size: 0.8rem;
	}

	.toggle-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface-2);
		cursor: pointer;
		font-size: 0.875rem;
	}
	.toggle-row input {
		accent-color: var(--accent);
	}

	.counts {
		margin-top: 1.25rem;
	}

	.emoji-grid {
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 0.5rem;
		max-height: 420px;
		overflow-y: auto;
		margin: 0.75rem 0 1.25rem;
		padding: 0.5rem;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--surface);
	}

	.emoji-tile {
		display: grid;
		grid-template-columns: 40px 1fr;
		grid-template-rows: auto auto;
		column-gap: 0.5rem;
		align-items: center;
		padding: 0.4rem;
		border-radius: 10px;
		background: var(--surface-2);
		min-width: 0;
	}
	.emoji-tile img {
		grid-row: 1 / 3;
		width: 40px;
		height: 40px;
		object-fit: contain;
	}
	.emoji-tile code {
		font-size: 0.72rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.badge {
		font-family: var(--font-mono);
		font-size: 0.62rem;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--accent);
	}
	.emoji-tile[data-action='keep'] .badge {
		color: var(--muted);
	}
	.emoji-tile[data-action='replace'] .badge {
		color: var(--warn);
	}
	.emoji-tile[data-action='conflict'] {
		opacity: 0.55;
	}
	.emoji-tile[data-action='conflict'] .badge {
		color: var(--error);
	}

	.details {
		margin-bottom: 1.25rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 0.6rem 0.9rem;
	}
	.details summary {
		font-family: var(--font-mono);
		font-size: 0.8rem;
		cursor: pointer;
	}
	.file-notes {
		margin: 0.5rem 0 0;
		padding-left: 1rem;
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	footer {
		text-align: center;
		font-size: 0.78rem;
		color: var(--muted);
		margin-top: 2rem;
	}
	footer a {
		color: var(--muted);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	footer a:hover {
		color: var(--accent);
	}
	footer a:focus-visible,
	.toggle-row:focus-within {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.sep {
		margin: 0 0.4rem;
	}

	.support-cta {
		margin-top: 4rem;
	}

	@media (max-width: 480px) {
		main {
			padding: 2rem 1rem 4rem;
		}
		.emoji-grid {
			grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
		}
	}
</style>
