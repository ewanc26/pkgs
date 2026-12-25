<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowLeft, Search, Square } from '@lucide/svelte';
	import tourmalineIcon from '../assets/tools/tourmaline.svg';
	import { buildDiagnostics, type UiError } from '../diagnostics/report';
	import { describeToolError } from '../diagnostics/tool-error';
	import { resolveAccount } from '../oauth/client';
	import {
		readPlays,
		summarise,
		untilStopped,
		type ListeningSummary
	} from '../tourmaline/listening';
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

	let handle = $state('');
	let busy = $state(false);
	let status = $state('');
	let error = $state.raw<{ error: UiError; diagnostics: string } | null>(null);
	let summary = $state.raw<ListeningSummary | null>(null);
	let controller: AbortController | null = null;

	onDestroy(() => {
		controller?.abort();
		onbusychange(false);
	});

	async function look(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const input = handle.trim().replace(/^@/, '');
		if (!input || busy) return;
		const current = new AbortController();
		controller = current;
		busy = true;
		onbusychange(true);
		error = null;
		summary = null;
		status = 'Looking up the account...';
		try {
			const account = await untilStopped(resolveAccount(input), current.signal);
			status = 'Fetching plays. A large history can take a few minutes...';
			let progress = status;
			const plays = await readPlays(
				account.pds,
				account.did,
				(count) =>
					(status = progress = `Read ${number(count)} ${count === 1 ? 'play' : 'plays'}...`),
				current.signal,
				{
					onWait: (seconds, reason) => {
						const cause = {
							limit: 'The server asked for a pause.',
							fault: 'The server had a problem.',
							network: 'The server could not be reached.'
						}[reason];
						status = seconds ? `${cause} Trying again in ${seconds} seconds...` : progress;
					}
				}
			);
			if (!plays) {
				status = 'Stopped.';
				return;
			}
			summary = summarise(plays);
			status = summary ? 'Done.' : 'This account has no Teal.fm plays with a time on them.';
		} catch (cause) {
			if (current.signal.aborted) {
				status = 'Stopped.';
				return;
			}
			status = '';
			error = {
				error: describeToolError(cause, 'Tourmaline'),
				diagnostics: buildDiagnostics({
					appVersion: appInfo.version,
					platform: [appInfo.os, appInfo.arch].filter(Boolean).join(' ') || 'unknown',
					tool: 'tourmaline',
					step: 'read plays',
					error: cause
				})
			};
		} finally {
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
		<img src={tourmalineIcon} alt="" width="30" height="30" />
		<div>
			<h1>Tourmaline</h1>
			<p>Your Teal.fm listening, counted</p>
		</div>
	</div>

	<p class="intro">
		No sign-in: this reads public plays and writes nothing. It is a first version. Personality,
		genre, mood, charts and share images are only on the web at croft.click/tourmaline. Minutes are
		estimated: a play with no length counts as 3.5 minutes, and none counts for more than an hour.
	</p>

	<form onsubmit={look}>
		<label for="tourmaline-handle">Handle or DID</label>
		<input
			id="tourmaline-handle"
			type="text"
			bind:value={handle}
			placeholder="you.bsky.social"
			autocapitalize="none"
			spellcheck="false"
			disabled={busy}
		/>
		<button type="submit" class="action" disabled={busy || !handle.trim()}>
			<Search size={13} aria-hidden="true" /> Count plays
		</button>
		{#if busy}
			<button type="button" class="action" onclick={() => controller?.abort()}>
				<Square size={13} aria-hidden="true" /> Stop
			</button>
		{/if}
	</form>

	{#if error}
		<ErrorPanel
			error={error.error}
			diagnostics={error.diagnostics}
			ondismiss={() => (error = null)}
		/>
	{/if}
	<p class="intro" role="status" aria-live="polite">{status}</p>

	{#if summary}
		<dl>
			<dt>Plays</dt>
			<dd>{number(summary.plays)}</dd>
			<dt>Artists</dt>
			<dd>{number(summary.artists)}</dd>
			<dt>Tracks</dt>
			<dd>{number(summary.tracks)}</dd>
			<dt>Estimated minutes</dt>
			<dd>{number(summary.minutes)}</dd>
			<dt>Days with a play</dt>
			<dd>{number(summary.daysListened)}</dd>
			<dt>Longest run of days</dt>
			<dd>{number(summary.longestStreak)}</dd>
			<dt>Busiest hour</dt>
			<dd>{String(summary.busiestHour).padStart(2, '0')}:00</dd>
			<dt>First and latest play</dt>
			<dd>{summary.first} to {summary.last}</dd>
		</dl>

		{#each [['Top artists', summary.topArtists], ['Top tracks', summary.topTracks], ['Top albums', summary.topAlbums]] as const as [title, list] (title)}
			{#if list.length}
				<h2>{title}</h2>
				<ol>
					{#each list as entry, index (index)}
						<li>
							{entry.name}
							<small
								>{entry.artist ? `${entry.artist}, ` : ''}{number(entry.count)}
								{entry.count === 1 ? 'play' : 'plays'}</small
							>
						</li>
					{/each}
				</ol>
			{/if}
		{/each}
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
	small {
		margin: 0 0 0.75rem;
		color: var(--muted);
		line-height: 1.55;
	}
	h2 {
		font-size: 0.95rem;
	}
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}
	input {
		flex: 1;
		min-width: 14rem;
		padding: 0.4rem 0.6rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text);
	}
	button {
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
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.3rem 1rem;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
	}
	li {
		overflow-wrap: anywhere;
	}
</style>
