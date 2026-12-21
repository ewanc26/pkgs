<script lang="ts">
	// Month names are plain English; the codec stores 1-12, with 0 for not set.
	const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
	const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import type { Client } from '@atproto/lex';
	import {
		RANGES,
		convertModel,
		getCurrent,
		list as listStored,
		publish,
		remove,
		setCurrent,
		update,
		validateRcd,
		type Generation,
		type LossyField,
		type Mii,
		type StoredCharacter
	} from '@ewanc26/mii';
	import { ArrowLeft } from '@lucide/svelte';
	import { SignInForm, StepCard } from '@ewanc26/landing-ui';
	import { initOAuth, signInWithOAuth } from '#lib/core/oauth.js';
	import { transportOf } from '#lib/core/records.js';
	import { defaultMii, getPath, hasField, setPath } from '../../lib/editor/state.ts';
	import { gridFor, wiiStyleMax } from '../../lib/editor/grids.ts';
	import { BASIC_SLIDERS, SECTIONS } from '../../lib/editor/sections.ts';
	import { exportAs, importBytes } from '../../lib/editor/files.ts';
	import StyleGrid from '../../lib/components/StyleGrid.svelte';
	import ColourPicker from '../../lib/components/ColourPicker.svelte';
	import RangeSlider from '../../lib/components/RangeSlider.svelte';
	import Placeholder from '../../lib/components/Placeholder.svelte';
	import FaceLibrary from '../../lib/components/FaceLibrary.svelte';
	import FeaturePreview from '../../lib/components/FeaturePreview.svelte';
	import { indexedDbStore, memoryStore, type ArchiveSummary } from '../../lib/library/store.ts';

	let library = $state<ArchiveSummary | undefined>();
	// The face library stays in this browser: IndexedDB where there is one, memory otherwise.
	const libraryStore = typeof indexedDB === 'undefined' ? memoryStore() : indexedDbStore(indexedDB);
	let mii = $state<Mii>(defaultMii('wiiu'));
	let origin = $state<'editor' | 'file'>('editor');
	let editingRkey = $state<string | null>(null);

	let client = $state<Client | null>(null);
	let handle = $state('');
	let signingIn = $state(false);
	let authError = $state<string | null>(null);

	let saved = $state<StoredCharacter[]>([]);
	let currentUri = $state<string | null>(null);
	let busy = $state(false);
	let message = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
	let lossy = $state<LossyField[]>([]);
	let assumptions = $state<string[]>([]);
	let importNotes = $state<string[]>([]);
	let confirmDelete = $state<string | null>(null);

	const issues = $derived(validateRcd(mii));
	const range = (path: string) => RANGES[mii.generation][path];
	const gen = $derived(mii.generation);

	function say(kind: 'ok' | 'error', text: string) {
		message = { kind, text };
	}

	function change(path: string, value: unknown) {
		setPath(mii, path, value);
	}

	function switchGeneration(to: Generation) {
		if (to === mii.generation) return;
		const result = convertModel($state.snapshot(mii) as Mii, to);
		mii = result.mii;
		lossy = result.lossy;
		assumptions = result.assumptions;
		say('ok', `Now editing a ${to === 'wii' ? 'Wii' : 'Wii U'} Mii.`);
	}

	// ─── account ────────────────────────────────────────────────────────────────

	async function handleSignIn(who: string) {
		signingIn = true;
		authError = null;
		try {
			await signInWithOAuth(who);
		} catch (err: any) {
			if (!err.message?.includes('redirect')) authError = err.message ?? 'Sign-in failed';
			signingIn = false;
		}
	}

	async function refresh() {
		if (!client) return;
		const t = transportOf(client);
		saved = await listStored(t);
		currentUri = (await getCurrent(t))?.uri ?? null;
	}

	async function guarded(work: () => Promise<void>) {
		busy = true;
		try {
			await work();
		} catch (err) {
			say('error', (err as Error).message);
		} finally {
			busy = false;
		}
	}

	onMount(async () => {
		try {
			const signedIn = await initOAuth();
			if (signedIn) {
				client = signedIn;
				await refresh();
			}
		} catch (err) {
			console.error('OAuth init error:', err);
		}
	});

	const save = () =>
		guarded(async () => {
			if (!client) return;
			const t = transportOf(client);
			const snapshot = $state.snapshot(mii) as Mii;
			if (editingRkey) {
				await update(t, editingRkey, snapshot, { origin });
				say('ok', 'Saved.');
			} else {
				const made = await publish(t, snapshot, { origin });
				editingRkey = made.rkey;
				say('ok', 'Saved as a new Mii.');
			}
			await refresh();
		});

	const saveAsNew = () =>
		guarded(async () => {
			if (!client) return;
			const made = await publish(transportOf(client), $state.snapshot(mii) as Mii, { origin });
			editingRkey = made.rkey;
			say('ok', 'Saved as a new Mii.');
			await refresh();
		});

	function open(entry: StoredCharacter) {
		if (!entry.mii.ok) return say('error', entry.mii.errors[0]?.message ?? 'This record can’t be read.');
		mii = entry.mii.value;
		editingRkey = entry.rkey;
		lossy = [];
		assumptions = [];
		say('ok', `Editing “${mii.name}”.`);
	}

	const duplicate = (entry: StoredCharacter) =>
		guarded(async () => {
			if (!client || !entry.mii.ok) return;
			const copy: Mii = { ...entry.mii.value, name: `${entry.mii.value.name} 2`.slice(0, 10) };
			await publish(transportOf(client), copy, { origin: 'editor' });
			say('ok', 'Duplicated.');
			await refresh();
		});

	const makeCurrent = (entry: StoredCharacter) =>
		guarded(async () => {
			if (!client) return;
			await setCurrent(transportOf(client), entry);
			currentUri = entry.uri;
			say('ok', 'Marked as your Mii.');
		});

	const removeEntry = (entry: StoredCharacter) =>
		guarded(async () => {
			if (!client) return;
			await remove(transportOf(client), entry.rkey);
			if (editingRkey === entry.rkey) editingRkey = null;
			confirmDelete = null;
			say('ok', 'Deleted.');
			await refresh();
		});

	function newMii() {
		mii = defaultMii(gen);
		editingRkey = null;
		origin = 'editor';
		lossy = [];
		importNotes = [];
		say('ok', 'Started a new Mii.');
	}

	// ─── files ──────────────────────────────────────────────────────────────────

	async function onFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const result = importBytes(new Uint8Array(await file.arrayBuffer()));
		if (!result.ok) return say('error', result.errors.map((e) => e.message).join(' '));
		mii = result.value.mii;
		editingRkey = null;
		origin = 'file';
		lossy = [];
		importNotes = result.value.warnings.map((w) => w.message);
		say('ok', `Imported a ${result.value.format === 'rcd' ? 'Wii' : 'Wii U'} Mii. Its Mii ID, system ID and creator MAC were dropped.`);
	}

	function download(format: 'rcd' | 'ffsd') {
		const out = exportAs($state.snapshot(mii) as Mii, format);
		lossy = out.lossy;
		assumptions = out.assumptions;
		const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: 'application/octet-stream' }));
		const a = document.createElement('a');
		a.href = url;
		a.download = out.filename;
		a.click();
		URL.revokeObjectURL(url);
		say('ok', `Exported ${out.filename}.`);
	}

	const isFlag = (p: string) => ['hair.flip', 'mole.enabled', 'favourite'].includes(p);
</script>

<svelte:head>
	<title>Editor — @mii</title>
</svelte:head>

<main>
	<a href={resolve('/')} class="back inline-flex items-center gap-1"><ArrowLeft size={13} /> Back</a>
	<h1>Mii editor</h1>

	{#if message}
		<p class="message {message.kind}" role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>
	{/if}

	<div class="layout">
		<aside>
			<Placeholder {mii} />
			{#if library}
				<FeaturePreview {mii} archive={library.archive} />
			{/if}
			<FaceLibrary store={libraryStore} onchange={(next) => (library = next)} />

			<fieldset class="gen">
				<legend>Generation</legend>
				<label><input type="radio" name="generation" checked={gen === 'wii'} onchange={() => switchGeneration('wii')} /> Wii</label>
				<label><input type="radio" name="generation" checked={gen === 'wiiu'} onchange={() => switchGeneration('wiiu')} /> Wii U</label>
			</fieldset>

			{#if lossy.length || assumptions.length}
				<div class="notice" role="status">
					{#if lossy.length}
						<strong>This format can’t keep:</strong>
						<ul>
							{#each lossy as l (l.path)}<li><code>{l.path}</code>{l.from !== undefined ? ` (${l.from})` : ''}: {l.reason}</li>{/each}
						</ul>
					{/if}
					{#if assumptions.length}
						<strong>Assumed, not verified:</strong>
						<ul>
							{#each assumptions as a (a)}<li>{a}</li>{/each}
						</ul>
					{/if}
				</div>
			{/if}
			{#if importNotes.length}
				<div class="notice" role="alert">
					<strong>The file had problems (kept as-is):</strong>
					<ul>{#each importNotes as n (n)}<li>{n}</li>{/each}</ul>
				</div>
			{/if}

			<div class="files">
				<label class="btn">Import .rcd / .ffsd<input type="file" accept=".rcd,.ffsd" onchange={onFile} hidden /></label>
				<button type="button" class="btn" onclick={() => download('rcd')} disabled={issues.length > 0}>Export .rcd</button>
				<button type="button" class="btn" onclick={() => download('ffsd')} disabled={issues.length > 0}>Export .ffsd</button>
				<p class="hint">
					Importing from a Pretendo Network ID isn’t offered: Pretendo’s terms don’t allow third-party
					clients. <a href={resolve('/about')}>Why</a>. Import a <code>.ffsd</code> instead.
				</p>
				<p class="hint">
					A face library from your own console lets the editor draw your Mii’s eyes, eyebrows, nose and
					mouth (above). Drawing the whole Mii, PNG and GLB export, expressions and camera presets aren’t
					built yet. <a href={resolve('/about')}>What’s missing</a>.
				</p>
			</div>
		</aside>

		<section class="edit">
			{#if issues.length}
				<p class="message error" role="alert">Can’t save or export yet: {issues[0].message}</p>
			{/if}

			<nav class="jump" aria-label="Editor sections">
					<a href="#sec-basics">Basics</a>
					{#each SECTIONS as section (section.id)}
						<a href={`#sec-${section.id}`}>{section.label}</a>
					{/each}
				</nav>

				<fieldset id="sec-basics">
				<legend>Basics</legend>
				<label class="text">Name <input maxlength="10" value={mii.name} oninput={(e) => change('name', e.currentTarget.value)} /> <span class="count">{mii.name.length}/10</span></label>
				<label class="text">Creator <input maxlength="10" value={mii.creatorName} oninput={(e) => change('creatorName', e.currentTarget.value)} /> <span class="count">{mii.creatorName.length}/10</span></label>
				<fieldset class="inline">
					<legend>Sex</legend>
					<label><input type="radio" name="sex" checked={mii.sex === 'male'} onchange={() => change('sex', 'male')} /> Male</label>
					<label><input type="radio" name="sex" checked={mii.sex === 'female'} onchange={() => change('sex', 'female')} /> Female</label>
				</fieldset>
					<label class="text">Birth month
						<select value={String(mii.birthday.month)} onchange={(e) => change('birthday.month', Number(e.currentTarget.value))}>
							<option value="0">Not set</option>
							{#each MONTHS as name, i (name)}<option value={String(i + 1)}>{name}</option>{/each}
						</select>
					</label>
					<label class="text">Birth day
						<select value={String(mii.birthday.day)} onchange={(e) => change('birthday.day', Number(e.currentTarget.value))}>
							<option value="0">Not set</option>
							{#each DAYS as d (d)}<option value={String(d)}>{d}</option>{/each}
						</select>
					</label>
				<label><input type="checkbox" checked={mii.favourite} onchange={(e) => change('favourite', e.currentTarget.checked)} /> Favourite</label>
				{#each BASIC_SLIDERS as s (s.path)}
					<RangeSlider label={s.label} value={getPath(mii, s.path) as number} min={range(s.path).min} max={range(s.path).max} fallback={range(s.path).default} oninput={(v) => change(s.path, v)} />
				{/each}
			</fieldset>

			{#each SECTIONS as section (section.id)}
				<fieldset id={`sec-${section.id}`}>
					<legend>{section.label}</legend>
					{#if section.grid}
						{@const grid = gridFor(section.grid.part, gen)}
						<StyleGrid
							label={`${section.label} style`}
							{grid}
							value={getPath(mii, section.grid.path) as number}
							disabledAbove={gen === 'wii' ? wiiStyleMax(section.grid.part) : undefined}
							onpick={(id) => change(section.grid!.path, id)}
						/>
					{/if}
					{#if section.colour}
						{@const c = section.colour}
						<ColourPicker label={c.label} value={getPath(mii, c.path) as number} max={range(c.path).max} onpick={(v) => change(c.path, v)} />
					{/if}
					{#each section.toggles ?? [] as t (t.path)}
						<label><input type="checkbox" checked={Boolean(getPath(mii, t.path))} onchange={(e) => change(t.path, e.currentTarget.checked)} /> {t.label}</label>
					{/each}
					{#each section.sliders as s (s.path)}
						{@const present = hasField(gen, s.path)}
						<RangeSlider
							label={s.label}
							value={present ? (getPath(mii, s.path) as number) : undefined}
							min={present ? range(s.path).min : 0}
							max={present ? range(s.path).max : 1}
							fallback={present ? range(s.path).default : undefined}
							disabled={!present}
							note={`Not in the ${gen === 'wii' ? 'Wii' : 'Wii U'} format.`}
							oninput={(v) => change(s.path, v)}
						/>
					{/each}
				</fieldset>
			{/each}
		</section>

		<section class="account">
			<h2>Your Miis</h2>
			{#if !client}
				<StepCard eyebrow="Sign in" title="Sign in to ATProto" description="Needed to save, list and delete your Miis. You can keep editing without it.">
					<SignInForm tool="mii" bind:handle loading={signingIn} error={authError} onsubmit={handleSignIn} />
				</StepCard>
			{:else}
				<div class="row">
					<button type="button" class="btn primary" onclick={save} disabled={busy || issues.length > 0}>{editingRkey ? 'Save changes' : 'Save as new'}</button>
					{#if editingRkey}<button type="button" class="btn" onclick={saveAsNew} disabled={busy || issues.length > 0}>Save as copy</button>{/if}
					<button type="button" class="btn" onclick={newMii} disabled={busy}>New Mii</button>
				</div>
				{#if saved.length === 0}
					<p class="hint">Nothing saved yet.</p>
				{/if}
				<ul class="saved">
					{#each saved as entry (entry.uri)}
						<li class:active={entry.rkey === editingRkey}>
							<span class="who">
								{entry.mii.ok ? entry.mii.value.name || '(unnamed)' : 'Unreadable record'}
								<small>{entry.mii.ok ? (entry.mii.value.generation === 'wii' ? 'Wii' : 'Wii U') : entry.mii.errors[0]?.message}</small>
								{#if entry.uri === currentUri}<em>my Mii</em>{/if}
							</span>
							<span class="actions">
								<button type="button" onclick={() => open(entry)} disabled={busy || !entry.mii.ok}>Edit</button>
								<button type="button" onclick={() => duplicate(entry)} disabled={busy || !entry.mii.ok}>Duplicate</button>
								<button type="button" onclick={() => makeCurrent(entry)} disabled={busy || entry.uri === currentUri}>Set as mine</button>
								{#if confirmDelete === entry.rkey}
									<button type="button" class="danger" onclick={() => removeEntry(entry)} disabled={busy}>Confirm delete</button>
									<button type="button" onclick={() => (confirmDelete = null)}>Cancel</button>
								{:else}
									<button type="button" onclick={() => (confirmDelete = entry.rkey)} disabled={busy}>Delete</button>
								{/if}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</main>

<style>
	main {
		max-width: 84rem;
		margin: 0 auto;
		padding: 1.5rem 1rem 3rem;
		display: grid;
		gap: 1rem;
	}
	.back {
		color: var(--text-muted);
		text-decoration: none;
	}
	.layout {
		display: grid;
		grid-template-columns: 18rem 1fr;
		gap: 1.25rem;
		align-items: start;
	}
	/* Keeps the section links in view while the long form scrolls under them. */
	.jump {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		padding: 0.5rem 0;
		background: var(--bg);
	}
	.jump a {
		font-size: 0.8rem;
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		color: var(--text-muted);
		text-decoration: none;
	}
	.jump a:hover,
	.jump a:focus-visible {
		color: var(--text);
		border-color: var(--accent);
	}
	.edit fieldset {
		scroll-margin-top: 4rem;
	}
	.account {
		grid-column: 1 / -1;
	}
	aside {
		display: grid;
		gap: 1rem;
		position: sticky;
		top: 1rem;
	}
	.edit {
		display: grid;
		gap: 1rem;
	}
	fieldset {
		border: 1px solid var(--border);
		border-radius: 0.75rem;
		padding: 0.75rem 1rem 1rem;
		display: grid;
		gap: 0.75rem;
		background: var(--surface);
	}
	fieldset.inline {
		border: none;
		padding: 0;
		display: flex;
		gap: 1rem;
		background: none;
	}
	legend {
		padding: 0 0.4rem;
		color: var(--accent-bright);
	}
	.gen {
		display: flex;
		gap: 1rem;
	}
	.text {
		display: grid;
		gap: 0.25rem;
		font-size: 0.85rem;
		color: var(--text-muted);
	}
	input:not([type]),
	select {
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 0.4rem;
		padding: 0.4rem 0.6rem;
		max-width: 14rem;
	}
	.btn,
	.saved button {
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		padding: 0.45rem 0.8rem;
		cursor: pointer;
		font: inherit;
		text-align: center;
	}
	.btn.primary {
		background: var(--accent-dim);
		border-color: var(--accent);
	}
	button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	button:focus-visible,
	input:focus-visible,
	.btn:focus-within {
		outline: 2px solid var(--accent-bright);
		outline-offset: 2px;
	}
	.danger {
		border-color: var(--error) !important;
		color: var(--error);
	}
	.files {
		display: grid;
		gap: 0.5rem;
	}
	.hint {
		font-size: 0.85rem;
		line-height: 1.5;
		color: var(--text-muted);
		margin: 0;
	}
	.message {
		margin: 0;
		padding: 0.5rem 0.8rem;
		border-radius: 0.5rem;
		border: 1px solid var(--border);
	}
	.message.error {
		border-color: var(--error);
		color: var(--error);
	}
	.notice {
		font-size: 0.82rem;
		border: 1px solid var(--warn);
		border-radius: 0.5rem;
		padding: 0.5rem 0.8rem;
		color: var(--text-muted);
	}
	.notice ul {
		margin: 0.25rem 0;
		padding-left: 1.1rem;
	}
	.row {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}
	.saved {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.5rem;
	}
	.saved li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		padding: 0.6rem 0.8rem;
		border: 1px solid var(--border);
		border-radius: 0.6rem;
	}
	.saved li.active {
		border-color: var(--accent);
	}
	.who small {
		color: var(--text-dim);
		margin-left: 0.5rem;
	}
	.who em {
		margin-left: 0.5rem;
		color: var(--accent-bright);
		font-style: normal;
	}
	.actions {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}
	@media (max-width: 52rem) {
		.layout {
			grid-template-columns: 1fr;
		}
		aside {
			position: static;
		}
	}
</style>
