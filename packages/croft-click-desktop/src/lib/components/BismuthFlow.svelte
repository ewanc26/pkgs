<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowLeft, Clipboard, FileText, FolderOpen, Save, Search } from '@lucide/svelte';
	import { recordToMarkdown } from '@ewanc26/bismuth/browser';
	import bismuthIcon from '../assets/tools/bismuth.svg';
	import {
		convertPublication,
		listPublications,
		type Publication,
		type PublicationDocuments
	} from '../bismuth/publication';
	import { describeToolError } from '../diagnostics/tool-error';
	import { buildDiagnostics, type UiError } from '../diagnostics/report';
	import {
		copyToClipboard,
		pickJsonRecord,
		saveMarkdownFile,
		saveMarkdownFolder,
		type MarkdownWrite
	} from '../files/read';
	import { resolveAccount } from '../oauth/client';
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

	let mode = $state<'publication' | 'file'>('publication');
	let frontmatter = $state(true);
	let busy = $state(false);
	let status = $state('');
	let error = $state.raw<{ error: UiError; diagnostics: string } | null>(null);

	let handle = $state('');
	let account = $state.raw<{ did: string; pds: string; handle: string } | null>(null);
	let publications = $state.raw<Publication[] | null>(null);
	let chosen = $state.raw<Publication | null>(null);
	let documents = $state.raw<PublicationDocuments | null>(null);
	let saved = $state.raw<MarkdownWrite | null>(null);

	let single = $state.raw<{ name: string; markdown: string; warning?: string } | null>(null);

	onDestroy(() => onbusychange(false));

	/** Run one action at a time, turning anything thrown into an error panel. */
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
			error = {
				error: describeToolError(cause, 'Bismuth'),
				diagnostics: buildDiagnostics({
					appVersion: appInfo.version,
					platform: [appInfo.os, appInfo.arch].filter(Boolean).join(' ') || 'unknown',
					tool: 'bismuth',
					step,
					error: cause
				})
			};
		} finally {
			busy = false;
			onbusychange(false);
		}
	}

	function findPublications(event: SubmitEvent): void {
		event.preventDefault();
		const input = handle.trim().replace(/^@/, '');
		if (!input) return;
		void run('find publications', 'Looking up publications...', async () => {
			publications = null;
			chosen = null;
			documents = null;
			saved = null;
			account = await resolveAccount(input);
			publications = await listPublications(account.pds, account.did);
			status =
				publications.length === 0
					? 'This account has no standard.site publications.'
					: `Found ${publications.length} publication${publications.length === 1 ? '' : 's'}.`;
		});
	}

	function convert(publication: Publication): void {
		const owner = account;
		if (!owner) return;
		void run('convert publication', 'Fetching and converting documents...', async () => {
			chosen = publication;
			documents = null;
			saved = null;
			documents = await convertPublication(owner.pds, owner.did, publication.uri, frontmatter);
			const count = documents.converted.length;
			status =
				count === 0 && documents.failed.length === 0
					? 'This publication has no documents.'
					: `Converted ${count} document${count === 1 ? '' : 's'}. Nothing is saved yet.`;
		});
	}

	function saveAll(): void {
		const files = documents?.converted.map((entry) => ({
			name: entry.fileName,
			contents: entry.markdown
		}));
		if (!files?.length) return;
		void run('save documents', 'Saving...', async () => {
			const result = await saveMarkdownFolder(files);
			if (!result) {
				status = 'Nothing was saved.';
				return;
			}
			saved = result;
			status = `Saved ${result.written.length} file${result.written.length === 1 ? '' : 's'}.`;
		});
	}

	function chooseRecord(): void {
		void run('convert file', 'Converting...', async () => {
			const picked = await pickJsonRecord();
			if (!picked) {
				status = '';
				return;
			}
			single = null;
			const { markdown, warning } = await recordToMarkdown(JSON.parse(picked.text), {
				frontmatter
			});
			single = { name: picked.name.replace(/\.json$/i, '') + '.md', markdown, warning };
			status = 'Converted. Nothing is saved yet.';
		});
	}

	function saveSingle(): void {
		const current = single;
		if (!current) return;
		void run('save file', 'Saving...', async () => {
			const path = await saveMarkdownFile(current.markdown, current.name);
			status = path ? `Saved to ${path}.` : 'Nothing was saved.';
		});
	}

	async function copySingle(): Promise<void> {
		if (!single) return;
		status = (await copyToClipboard(single.markdown)) ? 'Copied.' : 'Could not copy.';
	}
</script>

<div class="flow">
	<button type="button" class="back-btn" onclick={onback} disabled={busy}>
		<ArrowLeft size={13} aria-hidden="true" /> All tools
	</button>

	<div class="flow-brand">
		<img src={bismuthIcon} alt="" width="30" height="30" />
		<div>
			<h1>Bismuth</h1>
			<p>Save standard.site writing as Markdown</p>
		</div>
	</div>

	<p class="intro">
		No sign-in is needed: this reads public records and writes nothing to any account. Images are
		not downloaded, images from Leaflet and Offprint come out as empty links, and some block types
		(galleries, polls and some embeds, for example) are left out. Check the result before relying on
		it.
	</p>

	<div class="modes" role="group" aria-label="What to convert">
		<button
			type="button"
			aria-pressed={mode === 'publication'}
			onclick={() => (mode = 'publication')}
		>
			A publication
		</button>
		<button type="button" aria-pressed={mode === 'file'} onclick={() => (mode = 'file')}>
			A JSON file
		</button>
	</div>

	<label class="check-row">
		<input type="checkbox" bind:checked={frontmatter} disabled={busy} />
		<span class="check-copy">
			<span class="check-name">Add front matter</span>
			<span class="check-desc">
				Title and dates at the top of each standard.site document. Applies to the next conversion.
			</span>
		</span>
	</label>

	{#if error}
		<ErrorPanel
			error={error.error}
			diagnostics={error.diagnostics}
			ondismiss={() => (error = null)}
		/>
	{/if}

	<p class="status" role="status" aria-live="polite">{status}</p>

	{#if mode === 'publication'}
		<form onsubmit={findPublications}>
			<label for="bismuth-handle">Handle or DID</label>
			<div class="row">
				<input
					id="bismuth-handle"
					type="text"
					bind:value={handle}
					placeholder="you.bsky.social"
					autocapitalize="none"
					spellcheck="false"
				/>
				<button type="submit" class="action" disabled={busy || !handle.trim()}>
					<Search size={13} aria-hidden="true" /> Find publications
				</button>
			</div>
		</form>

		{#if publications?.length}
			<ul class="list">
				{#each publications as publication (publication.uri)}
					<li>
						<button
							type="button"
							class="choice"
							aria-pressed={chosen?.uri === publication.uri}
							disabled={busy}
							onclick={() => convert(publication)}
						>
							<span>{publication.name}</span>
							<small>{publication.url}</small>
						</button>
					</li>
				{/each}
			</ul>
		{/if}

		{#if documents}
			{#if documents.converted.length}
				<button type="button" class="action" onclick={saveAll} disabled={busy}>
					<FolderOpen size={13} aria-hidden="true" /> Save all to a folder
				</button>
				<ul class="list">
					{#each documents.converted as entry (entry.fileName)}
						<li>
							{entry.title} <small>{entry.fileName}</small>
							{#if entry.warning}<small class="warn">{entry.warning}</small>{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if documents.failed.length}
				<h2>Could not convert</h2>
				<ul class="list">
					{#each documents.failed as entry}
						<li>{entry.title} <small class="warn">{entry.reason}</small></li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if saved?.skipped.length}
			<p class="warn">
				Already in that folder, so left unchanged: {saved.skipped.join(', ')}
			</p>
		{/if}
	{:else}
		<p class="intro">
			A site.standard.document record, or Leaflet, Pckt or Offprint content. Pckt content stored in
			a separate blob only works through the publication option.
		</p>
		<button type="button" class="action" onclick={chooseRecord} disabled={busy}>
			<FileText size={13} aria-hidden="true" /> Choose a JSON file
		</button>
		{#if single}
			{#if single.warning}<p class="warn">{single.warning}</p>{/if}
			<div class="row">
				<button type="button" class="action" onclick={saveSingle} disabled={busy}>
					<Save size={13} aria-hidden="true" /> Save as Markdown
				</button>
				<button type="button" class="action" onclick={copySingle}>
					<Clipboard size={13} aria-hidden="true" /> Copy
				</button>
			</div>
			<pre>{single.markdown}</pre>
		{/if}
	{/if}
</div>

<style>
	.flow {
		max-width: 52rem;
		margin: 0 auto;
		padding: 0.5rem 1.5rem 3rem;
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
		margin: 0;
		color: var(--muted);
		font-size: 0.82rem;
		line-height: 1.55;
	}
	.intro,
	.status {
		margin-bottom: 0.75rem;
	}
	h2 {
		font-size: 0.95rem;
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
		font-size: 0.82rem;
		cursor: pointer;
	}
	button:disabled {
		cursor: default;
		opacity: 0.6;
	}
	button[aria-pressed='true'] {
		border-color: var(--accent);
		color: var(--accent-bright);
	}
	.modes,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}
	label[for='bismuth-handle'] {
		display: block;
		margin-bottom: 0.3rem;
		font-size: 0.82rem;
	}
	input[type='text'] {
		flex: 1;
		min-width: 14rem;
		padding: 0.4rem 0.6rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text);
	}
	.list {
		list-style: none;
		margin: 0.75rem 0;
		padding: 0;
		display: grid;
		gap: 0.4rem;
		overflow-wrap: anywhere;
	}
	.choice {
		width: 100%;
		flex-direction: column;
		align-items: flex-start;
	}
	.warn {
		display: block;
		color: var(--error);
	}
	pre {
		max-height: 20rem;
		overflow: auto;
		padding: 0.75rem;
		border-radius: 8px;
		border: 1px solid var(--border);
		background: var(--surface);
		font-size: 0.75rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
