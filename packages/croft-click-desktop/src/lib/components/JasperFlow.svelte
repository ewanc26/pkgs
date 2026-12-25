<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowLeft, Square, Upload } from '@lucide/svelte';
	import { isSessionError, type PermitWaitInfo } from '@ewanc26/croft-click-core';
	import jasperIcon from '../assets/tools/jasper.svg';
	import { buildDiagnostics, describeError, type UiError } from '../diagnostics/report';
	import { describeToolError } from '../diagnostics/tool-error';
	import { openExternalUrl } from '../files/read';
	import {
		countProgress,
		recheckAll,
		importExport,
		savedProgress,
		type ImportOutcome
	} from '../jasper/import';
	import { previewInstagramExport, type ExportPreview } from '../jasper/preview';
	import { compareWithAccount, type AccountComparison, type Target } from '../jasper/account';
	import { cancelSignIn, resolveAccount, signIn, type DesktopSession } from '../oauth/client';
	import { untilStopped } from '../tourmaline/listening';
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
	let status = $state('');
	let error = $state.raw<{ error: UiError; diagnostics: string } | null>(null);
	let preview = $state.raw<ExportPreview | null>(null);
	let fileName = $state('');
	let handle = $state('');
	let target = $state<Target>('grain');
	let comparison = $state.raw<(AccountComparison & { handle: string; target: Target }) | null>(
		null
	);

	let controller = $state.raw<AbortController | null>(null);

	let file = $state.raw<File | null>(null);
	let importing = $state(false);
	let stopRequested = $state(false);
	let retryRequested = false;
	let progress = $state.raw<{ done: number; total: number } | null>(null);
	let wait = $state.raw<PermitWaitInfo | null>(null);
	let problems = $state.raw<string[]>([]);
	let outcome = $state.raw<(ImportOutcome & { stopped: boolean; target: Target }) | null>(null);
	// Bumped when saved progress changes, as local storage is not reactive.
	let progressVersion = $state(0);

	let signInBusy = $state(false);
	let authUrl = $state<string | null>(null);
	let signInInfo = $state('');

	const SIGN_IN_LOST =
		'Your server no longer accepts this sign-in. Sign out, sign in and import again to carry on.';

	const saved = $derived.by(() => {
		void progressVersion;
		return file && session ? savedProgress(file, session.did, target) : null;
	});
	const counts = $derived(saved ? countProgress(saved) : null);
	// Grain never takes stories or videos, so theirs do not matter there.
	const undated = $derived(
		preview?.items.filter(
			(item) => item.createdAt === null && (target === 'spark' || (!item.isStory && !item.hasVideo))
		).length ?? 0
	);

	onDestroy(() => {
		controller?.abort();
		// Leaving the screen ends a run after the post being written.
		stopRequested = true;
		onbusychange(false);
	});

	async function read(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
		const input = event.currentTarget;
		const chosen = input.files?.[0];
		if (!chosen || busy) return;
		// Choosing the same file again should read it again.
		input.value = '';
		busy = true;
		onbusychange(true);
		error = null;
		preview = null;
		comparison = null;
		outcome = null;
		problems = [];
		file = null;
		fileName = chosen.name;
		status = 'Reading the export...';
		try {
			preview = await previewInstagramExport(chosen);
			file = chosen;
			status = 'Done. Nothing was sent anywhere.';
		} catch (cause) {
			fail(cause, 'read export');
		} finally {
			busy = false;
			onbusychange(false);
		}
	}

	function fail(cause: unknown, step: string, plain?: UiError): void {
		const described = plain ?? describeToolError(cause, 'Jasper');
		status = '';
		error = {
			// A sign-in failure passes its own wording; nobody is signed in to sign out of.
			error: !plain && isSessionError(cause) ? { ...described, plain: SIGN_IN_LOST } : described,
			diagnostics: buildDiagnostics({
				appVersion: appInfo.version,
				platform: [appInfo.os, appInfo.arch].filter(Boolean).join(' ') || 'unknown',
				tool: 'jasper',
				step,
				error: cause
			})
		};
	}

	async function check(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const input = handle.trim().replace(/^@/, '');
		const checked = target;
		if (!input || busy || !preview) return;
		busy = true;
		onbusychange(true);
		error = null;
		comparison = null;
		status = 'Reading what the account already holds...';
		const items = preview.items;
		const current = new AbortController();
		controller = current;
		try {
			const account = await untilStopped(resolveAccount(input), current.signal);
			const result = await compareWithAccount(
				items,
				account.pds,
				account.did,
				checked,
				current.signal
			);
			comparison = { ...result, handle: account.handle, target: checked };
			status = 'Done. Nothing was written to the account.';
		} catch (cause) {
			if (current.signal.aborted) status = 'Stopped.';
			else fail(cause, 'check account');
		} finally {
			controller = null;
			busy = false;
			onbusychange(false);
		}
	}

	async function startImport(): Promise<void> {
		const chosen = file;
		const current = session;
		const to = target;
		if (!chosen || !current || busy) return;
		busy = true;
		importing = true;
		onbusychange(true);
		error = null;
		outcome = null;
		problems = [];
		progress = null;
		stopRequested = false;
		retryRequested = false;
		status = 'Checking what the account already holds...';
		try {
			const result = await importExport(current.client, chosen, to, {
				onLog: (level, message) => {
					if (level !== 'info') problems = [...problems, message].slice(-50);
				},
				onProgress: (done, total) => {
					status = 'Importing...';
					progress = { done, total };
				},
				onWait: (next) => (wait = next),
				isCancelled: () => stopRequested,
				retryNow: () => {
					const now = retryRequested;
					retryRequested = false;
					return now;
				}
			});
			outcome = { ...result, stopped: stopRequested, target: to };
			comparison = null;
			status = '';
			if (result.sessionError) fail(result.sessionError, 'import');
		} catch (cause) {
			fail(cause, 'import');
		} finally {
			wait = null;
			progressVersion++;
			importing = false;
			busy = false;
			onbusychange(false);
		}
	}

	function startOver(): void {
		if (file && session) recheckAll(file, session.did, target);
		progressVersion++;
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
				fail(cause, 'sign-in', describeError(cause, 'Jasper'));
			}
		} finally {
			signInBusy = false;
			authUrl = null;
		}
	}

	async function openAuthUrl(): Promise<void> {
		if (!authUrl) return;
		await openExternalUrl(authUrl).catch((cause) => fail(cause, 'open sign-in page'));
	}

	const number = (value: number) => value.toLocaleString('en-GB');
</script>

<div class="flow">
	<button type="button" class="back-btn" onclick={onback} disabled={busy}>
		<ArrowLeft size={13} aria-hidden="true" /> All tools
	</button>

	<div class="flow-brand">
		<img src={jasperIcon} alt="" width="30" height="30" />
		<div>
			<h1>Jasper</h1>
			<p>Instagram export to Grain or Spark</p>
		</div>
	</div>

	<p class="intro">
		Choose a ZIP of your Instagram data (in JSON format) to see what it holds. Choosing and
		comparing send nothing to your account; importing is a separate step that asks you to sign in.
		If Instagram split your export into several ZIP files, media held in another part is counted as
		missing. Only posts_1.json and one stories file are read.
	</p>

	<label for="jasper-zip">Instagram export (.zip)</label>
	<input id="jasper-zip" type="file" accept=".zip" onchange={read} disabled={busy} />

	{#if error}
		<ErrorPanel
			error={error.error}
			diagnostics={error.diagnostics}
			ondismiss={() => (error = null)}
		/>
	{/if}
	<p class="intro" role="status" aria-live="polite">{status}</p>

	{#if preview}
		<h2>{fileName}</h2>
		<dl>
			<dt>Posts</dt>
			<dd>{number(preview.posts)}</dd>
			<dt>Stories</dt>
			<dd>{number(preview.stories)}</dd>
			<dt>Photos</dt>
			<dd>{number(preview.photos)}</dd>
			<dt>Videos</dt>
			<dd>{number(preview.videos)}</dd>
			<dt>Left out for missing media</dt>
			<dd>{number(preview.missing)}</dd>
			<dt>Could not be read</dt>
			<dd>{number(preview.unreadable)}</dd>
			{#if preview.range}
				<dt>Oldest and newest</dt>
				<dd>{preview.range.first} to {preview.range.last}</dd>
			{/if}
		</dl>

		<h2>Compare with an account</h2>
		<p class="intro">
			Optional, with no sign-in: it reads the account's public records and writes nothing. A post
			counts as already there when a record has the same date and time, as when importing.
		</p>
		<form onsubmit={check}>
			<label for="jasper-handle">Handle or DID</label>
			<input
				id="jasper-handle"
				type="text"
				bind:value={handle}
				placeholder="you.bsky.social"
				autocapitalize="none"
				spellcheck="false"
				disabled={busy}
			/>
			<label for="jasper-target">Where you would import to</label>
			<select id="jasper-target" bind:value={target} disabled={busy}>
				<option value="grain">Grain (photos)</option>
				<option value="spark">Spark (photos, videos and stories)</option>
			</select>
			<button type="submit" disabled={busy || !handle.trim()}>Compare</button>
			{#if controller}
				<button type="button" onclick={() => controller?.abort()}>Stop</button>
			{/if}
		</form>

		{#if comparison}
			<h3>{comparison.handle} on {comparison.target === 'grain' ? 'Grain' : 'Spark'}</h3>
			<dl>
				<dt>Already there</dt>
				<dd>{number(comparison.present)}</dd>
				<dt>Not there yet</dt>
				<dd>{number(comparison.absent)}</dd>
				{#if comparison.target === 'grain'}
					<dt>Stories and videos, which Grain does not take</dt>
					<dd>{number(comparison.unsupported)}</dd>
				{/if}
				<dt>No date, so not matched</dt>
				<dd>{number(comparison.undated)}</dd>
			</dl>
		{/if}

		<h2>Import into your account</h2>
		<label for="jasper-import-target">Import to</label>
		<select id="jasper-import-target" bind:value={target} disabled={busy}>
			<option value="grain">Grain (photos)</option>
			<option value="spark">Spark (photos, videos and stories)</option>
		</select>
		{#if undated}
			<p class="intro">
				{number(undated)} entries in this export have no date. Jasper finds duplicates by date, so importing
				them twice would post them twice. The app does not import this export.
			</p>
		{:else if !session}
			<SignInPanel
				tool="Jasper"
				signingIn={signInBusy}
				waiting={authUrl !== null}
				{authUrl}
				info={signInInfo}
				onsignin={handleSignIn}
				onopenurl={openAuthUrl}
				oncancel={() => void cancelSignIn().catch((cause) => fail(cause, 'cancel sign-in'))}
			/>
		{:else}
			<p class="intro">
				Publishes to {session.handle ?? session.did}, publicly, on {target === 'grain'
					? 'Grain: one gallery per post, photos only. A photo over 1 MB is not imported'
					: 'Spark. A post with more than 12 photos, video mixed with photos, two videos, a video that is not MP4, a photo over 5 MB or a video over 300 MB is not imported at all'}.
				Posts already there are skipped. At most about 800 are imported a day from one file. It also
				writes one public croft.click usage record (a count and a time). The app does not delete
				what it has imported.
			</p>
			{#if counts?.done}
				<p class="intro">
					An earlier run of this file imported {number(counts.done)} posts. They are not checked again.
					<button type="button" onclick={startOver} disabled={busy}>Check them all again</button>
				</p>
			{/if}
			<button type="button" class="action" onclick={startImport} disabled={busy}>
				<Upload size={13} aria-hidden="true" />
				{counts?.done && counts.left > 0 ? 'Carry on importing' : 'Import into my account'}
			</button>
		{/if}

		{#if wait}
			<p class="intro" role="status">
				Your server asked us to slow down. Waiting {Math.ceil(wait.remainingSeconds)} seconds.
			</p>
			<button type="button" class="action" onclick={() => (retryRequested = true)}>Try now</button>
		{/if}
		{#if importing}
			{#if progress}
				<progress value={progress.done} max={progress.total}></progress>
				<p class="intro">{number(progress.done)} of {number(progress.total)}</p>
			{/if}
			<button
				type="button"
				class="action"
				onclick={() => (stopRequested = true)}
				disabled={stopRequested}
			>
				<Square size={13} aria-hidden="true" />
				{stopRequested ? 'Stopping...' : 'Stop'}
			</button>
		{/if}
		{#if outcome}
			<p role="status">
				{outcome.sessionError ? 'Sign-in lost.' : outcome.stopped ? 'Stopped.' : 'Finished.'}
				{number(outcome.imported)}
				{outcome.target === 'grain' ? 'photos' : 'posts and stories'} imported,
				{number(outcome.failed)} failed.
				{#if outcome.dailyLimitReached}
					The daily limit is reached; carry on tomorrow.
				{/if}
			</p>
		{/if}
		{#if problems.length}
			<ul>
				{#each problems as message, index (index)}
					<li>{message}</li>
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
	.intro {
		margin: 0 0 0.75rem;
		color: var(--muted);
		line-height: 1.55;
	}
	label {
		display: block;
		margin-bottom: 0.35rem;
	}
	.back-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		background: none;
		border: 0;
		padding: 0;
		color: var(--muted);
		cursor: pointer;
	}
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.25rem 1rem;
	}
	dd {
		margin: 0;
	}
</style>
