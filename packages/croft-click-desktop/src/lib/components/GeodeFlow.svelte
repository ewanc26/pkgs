<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowLeft, FileArchive, Search, Square, Upload } from '@lucide/svelte';
	import { packNameFor, summarisePlan, type EmojiArchive, type ImportPlan } from '@ewanc26/geode';
	import { isSessionError, type PermitWaitInfo } from '@ewanc26/croft-click-core';
	import geodeIcon from '../assets/tools/geode.svg';
	import { buildDiagnostics, describeError, type UiError } from '../diagnostics/report';
	import { describeToolError } from '../diagnostics/tool-error';
	import { openExternalUrl, pickEmojiArchive } from '../files/read';
	import { importEmoji, planEmoji, readArchive, type GeodeOutcome } from '../geode/import';
	import { cancelSignIn, signIn, type DesktopSession } from '../oauth/client';
	import ErrorPanel from './ErrorPanel.svelte';
	import SignInPanel from './SignInPanel.svelte';

	let {
		session,
		appInfo,
		onsignedin,
		onback,
		onbusychange
	}: {
		session: DesktopSession | null;
		appInfo: { version: string; os: string; arch: string };
		onsignedin: (session: DesktopSession) => void;
		onback: () => void;
		onbusychange: (busy: boolean) => void;
	} = $props();

	let busy = $state(false);
	let importing = $state(false);
	let stopRequested = $state(false);
	let status = $state('');
	let error = $state.raw<{ error: UiError; diagnostics: string } | null>(null);

	let file = $state.raw<File | null>(null);
	let packName = $state('');
	let description = $state('');
	let prefix = $state('');
	let overwrite = $state(false);
	let preview = $state.raw<{ archive: EmojiArchive; plan: ImportPlan } | null>(null);
	let outcome = $state.raw<GeodeOutcome | null>(null);
	let problems = $state.raw<string[]>([]);
	let skipped = $state.raw<EmojiArchive['skipped']>([]);
	let progress = $state.raw<{ done: number; total: number } | null>(null);
	let wait = $state.raw<PermitWaitInfo | null>(null);
	let retryRequested = false;

	let signInBusy = $state(false);
	let authUrl = $state<string | null>(null);
	let signInInfo = $state('');

	const SIGN_IN_LOST =
		'Your server no longer accepts this sign-in. Sign out, sign in and preview again to carry on.';

	const summary = $derived(preview ? summarisePlan(preview.plan) : null);
	const toWrite = $derived(summary ? summary.create + summary.replace + summary.addToPack : 0);

	// Leaving the screen ends a run after the emoji being written.
	onDestroy(() => {
		stopRequested = true;
		onbusychange(false);
	});

	function setError(cause: unknown, step: string, plain?: UiError): void {
		const described = plain ?? describeToolError(cause, 'Geode');
		error = {
			// A sign-in failure passes its own wording; nobody is signed in to sign out of.
			error: !plain && isSessionError(cause) ? { ...described, plain: SIGN_IN_LOST } : described,
			diagnostics: buildDiagnostics({
				appVersion: appInfo.version,
				platform: [appInfo.os, appInfo.arch].filter(Boolean).join(' ') || 'unknown',
				tool: 'geode',
				step,
				error: cause
			})
		};
	}

	async function run(step: string, label: string, action: () => Promise<void>): Promise<void> {
		if (busy) return;
		busy = true;
		onbusychange(true);
		error = null;
		status = label;
		try {
			await action();
		} catch (cause) {
			status = '';
			setError(cause, step);
		} finally {
			busy = false;
			onbusychange(false);
		}
	}

	/** Anything that changes what would be written makes the preview stale. */
	function stale(): void {
		preview = null;
		outcome = null;
		problems = [];
		skipped = [];
		status = '';
	}

	function chooseFile(): void {
		void run('choose file', 'Opening...', async () => {
			const picked = await pickEmojiArchive();
			status = '';
			if (!picked) return;
			file = picked;
			packName = packNameFor(picked.name);
			stale();
		});
	}

	function makePreview(event: SubmitEvent): void {
		event.preventDefault();
		const chosen = file;
		const current = session;
		if (!chosen || !current) return;
		void run('preview', 'Reading your images and account...', async () => {
			stale();
			stopRequested = false;
			retryRequested = false;
			const archive = await readArchive(chosen, prefix);
			skipped = archive.skipped;
			if (archive.emojis.length === 0) {
				preview = null;
				status = `No usable images in that file (${archive.skipped.length} skipped).`;
				return;
			}
			const options = { packName, description, overwrite };
			const plan = await planEmoji(current.session, archive, options, {
				onWait: (next) => (wait = next),
				isCancelled: () => stopRequested,
				retryNow: takeRetry
			})
				.catch((cause: unknown) => {
					if (stopRequested) return null;
					throw cause;
				})
				.finally(() => (wait = null));
			if (!plan || stopRequested) {
				status = 'Stopped. Nothing has been written.';
				return;
			}
			preview = { archive, plan };
			status = 'Preview ready. Nothing has been written.';
		});
	}

	function takeRetry(): boolean {
		const retry = retryRequested;
		retryRequested = false;
		return retry;
	}

	function startImport(): void {
		const current = session;
		const ready = preview;
		if (!current || !ready) return;
		void run('import', 'Importing...', async () => {
			stopRequested = false;
			retryRequested = false;
			importing = true;
			outcome = null;
			problems = [];
			progress = null;
			try {
				const result = await importEmoji(
					current.session,
					ready.archive,
					{ packName, description, overwrite },
					{
						onLog: (level, message) => {
							if (level !== 'info') problems = [...problems, message];
						},
						onProgress: (done, total) => (progress = { done, total }),
						onWait: (next) => (wait = next),
						isCancelled: () => stopRequested,
						retryNow: takeRetry
					}
				);
				outcome = result;
				preview = null;
				status = result.signInLost
					? SIGN_IN_LOST
					: result.cancelled
						? 'Stopped. Preview again to carry on from here.'
						: 'Finished.';
			} finally {
				importing = false;
				wait = null;
			}
		});
	}

	async function handleSignIn(identifier: string): Promise<void> {
		signInBusy = true;
		signInInfo = '';
		error = null;
		try {
			onsignedin(await signIn(identifier, { onAuthUrl: (url) => (authUrl = url) }));
		} catch (cause) {
			if (/cancelled/i.test(cause instanceof Error ? cause.message : String(cause))) {
				signInInfo = 'Sign-in was cancelled. You can try again when you are ready.';
			} else {
				setError(cause, 'sign-in', describeError(cause, 'Geode'));
			}
		} finally {
			signInBusy = false;
			authUrl = null;
		}
	}

	async function openAuthUrl(): Promise<void> {
		if (!authUrl) return;
		await openExternalUrl(authUrl).catch((cause) => setError(cause, 'open sign-in page'));
	}
</script>

<div class="flow">
	<button type="button" class="back-btn" onclick={onback} disabled={busy}>
		<ArrowLeft size={13} aria-hidden="true" /> All tools
	</button>

	<div class="flow-brand">
		<img src={geodeIcon} alt="" width="30" height="30" />
		<div>
			<h1>Geode</h1>
			<p>Images to a Colibri Social emoji pack</p>
		</div>
	</div>

	{#if error}
		<ErrorPanel
			error={error.error}
			diagnostics={error.diagnostics}
			ondismiss={() => (error = null)}
		/>
	{/if}

	{#if !session}
		<SignInPanel
			tool="Geode"
			signingIn={signInBusy}
			waiting={authUrl !== null}
			{authUrl}
			info={signInInfo}
			onsignin={handleSignIn}
			onopenurl={openAuthUrl}
			oncancel={() => void cancelSignIn().catch((cause) => setError(cause, 'cancel sign-in'))}
		/>
	{:else}
		<p class="intro">
			Writes a custom emoji and a pack entry to your account for each PNG, WebP or GIF up to 128 kB,
			plus one public croft.click usage record (a count and a time). Preview first: it writes
			nothing.
		</p>

		<button type="button" class="action" onclick={chooseFile} disabled={busy}>
			<FileArchive size={13} aria-hidden="true" /> Choose a ZIP or image
		</button>

		{#if file}
			<p class="intro">{file.name}</p>
			<form onsubmit={makePreview}>
				<label>
					Pack name
					<input type="text" bind:value={packName} oninput={stale} maxlength="64" disabled={busy} />
				</label>
				<label>
					Description (optional)
					<input type="text" bind:value={description} oninput={stale} disabled={busy} />
				</label>
				<label>
					Name prefix (optional)
					<input type="text" bind:value={prefix} oninput={stale} disabled={busy} />
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={overwrite} onchange={stale} disabled={busy} />
					Replace my emoji that have the same name but a different image
				</label>
				<button type="submit" class="action" disabled={busy || !packName.trim()}>
					<Search size={13} aria-hidden="true" /> Preview
				</button>
			</form>
		{/if}

		<p class="status" role="status" aria-live="polite">{status}</p>

		{#if preview && summary}
			<p>
				{summary.create} to add, {summary.replace} to replace, {summary.keep} already there,
				{summary.conflict} left alone because the name is taken, {summary.addToPack} to put in the pack{preview
					.plan.pack.existingUri
					? ' (which already exists)'
					: ''}.
			</p>
			<ul class="list">
				{#each preview.plan.emojis as entry (entry.file.name)}
					<li>:{entry.file.name}: <small>{entry.action}, {entry.file.path}</small></li>
				{/each}
			</ul>
			{#if toWrite}
				<button type="button" class="action" onclick={startImport} disabled={busy}>
					<Upload size={13} aria-hidden="true" /> Import into my account
				</button>
			{:else}
				<p class="intro">There is nothing to write.</p>
			{/if}
		{/if}

		{#if skipped.length}
			<h2>Skipped</h2>
			<ul class="list">
				{#each skipped as entry, index (index)}
					<li>{entry.path} <small>{entry.reason}</small></li>
				{/each}
			</ul>
		{/if}

		{#if wait}
			<p class="warn" role="status">
				Your server asked us to slow down. Waiting {Math.ceil(wait.remainingSeconds)} seconds.
			</p>
			<button type="button" class="action" onclick={() => (retryRequested = true)}>Try now</button>
			{#if !importing}
				<button type="button" class="action" onclick={() => (stopRequested = true)}>
					<Square size={13} aria-hidden="true" /> Stop
				</button>
			{/if}
		{/if}

		{#if importing}
			{#if progress}
				<progress value={progress.done} max={progress.total}></progress>
				<p class="intro">{progress.done} of {progress.total}</p>
			{/if}
			<button
				type="button"
				class="action"
				onclick={() => (stopRequested = true)}
				disabled={stopRequested}
			>
				<Square size={13} aria-hidden="true" />
				{stopRequested ? 'Stopping after this emoji...' : 'Stop'}
			</button>
		{/if}

		{#if outcome}
			<p>
				{outcome.created} added, {outcome.replaced} replaced, {outcome.added} put in the pack,
				{outcome.kept} already there, {outcome.conflicts} left alone, {outcome.failed.length} failed.
			</p>
		{/if}
		{#if problems.length}
			<ul class="list">
				{#each problems as message, index (index)}
					<li class="warn">{message}</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>

<style>
	.flow {
		max-width: 52rem;
		margin: 0 auto;
		padding: 0.5rem 1.5rem 3rem;
		font-size: 0.85rem;
	}
	.flow-brand {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin: 0.75rem 0;
	}
	.flow-brand h1 {
		margin: 0;
		font-size: 1.2rem;
	}
	.flow-brand p,
	.intro,
	.status,
	small {
		margin: 0 0 0.75rem;
		color: var(--muted);
		line-height: 1.55;
	}
	h2 {
		font-size: 0.95rem;
	}
	form {
		display: grid;
		gap: 0.6rem;
		justify-items: start;
		margin-bottom: 0.75rem;
	}
	label {
		display: grid;
		gap: 0.25rem;
		width: min(100%, 28rem);
	}
	label.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	input[type='text'] {
		padding: 0.4rem 0.6rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text);
	}
	button.action,
	.back-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.7rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface-2);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
	button:disabled {
		cursor: default;
		opacity: 0.6;
	}
	.list {
		list-style: none;
		padding: 0;
		max-height: 18rem;
		overflow: auto;
		display: grid;
		gap: 0.3rem;
		overflow-wrap: anywhere;
	}
	progress {
		width: 100%;
	}
	.warn {
		color: var(--error);
	}
</style>
