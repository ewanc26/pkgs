<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowLeft } from '@lucide/svelte';
	import jasperIcon from '../assets/tools/jasper.svg';
	import { buildDiagnostics, type UiError } from '../diagnostics/report';
	import { describeToolError } from '../diagnostics/tool-error';
	import { previewInstagramExport, type ExportPreview } from '../jasper/preview';
	import { compareWithAccount, type AccountComparison, type Target } from '../jasper/account';
	import { resolveAccount } from '../oauth/client';
	import { untilStopped } from '../tourmaline/listening';
	import ErrorPanel from './ErrorPanel.svelte';

	let {
		appInfo,
		onback,
		onbusychange
	}: {
		appInfo: { version: string; os: string; arch: string };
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

	onDestroy(() => {
		controller?.abort();
		onbusychange(false);
	});

	async function read(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
		const input = event.currentTarget;
		const file = input.files?.[0];
		if (!file || busy) return;
		// Choosing the same file again should read it again.
		input.value = '';
		busy = true;
		onbusychange(true);
		error = null;
		preview = null;
		comparison = null;
		fileName = file.name;
		status = 'Reading the export...';
		try {
			preview = await previewInstagramExport(file);
			status = 'Done. Nothing was sent anywhere.';
		} catch (cause) {
			fail(cause, 'read export');
		} finally {
			busy = false;
			onbusychange(false);
		}
	}

	function fail(cause: unknown, step: string): void {
		status = '';
		error = {
			error: describeToolError(cause, 'Jasper'),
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
			const result = await untilStopped(
				compareWithAccount(items, account.pds, account.did, checked),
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
			<p>Check an Instagram export</p>
		</div>
	</div>

	<p class="intro">
		This is a preview only: it shows what a ZIP of your Instagram data (in JSON format) holds. It
		does not sign in or import anything. To import to Grain or Spark, use the web version at
		croft.click/jasper or the command-line tool. If Instagram split your export into several ZIP
		files, media held in another part is counted as missing. Only posts_1.json and one stories file
		are read, as when importing.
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
