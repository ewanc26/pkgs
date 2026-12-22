<script lang="ts">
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
	import { ArrowLeft, Dices, Download, FilePlus, Save, Undo2, Upload } from '@lucide/svelte';
	import { SignInForm, StepCard } from '@ewanc26/landing-ui';
	import { initOAuth, signInWithOAuth } from '#lib/core/oauth.js';
	import { transportOf } from '#lib/core/records.js';
	import { defaultMii, getPath, hasField, randomMii, setPath } from '../../lib/editor/state.ts';
	import { gridFor, shortGrid, wiiStyleMax } from '../../lib/editor/grids.ts';
	import { BASIC_SLIDERS, SECTIONS } from '../../lib/editor/sections.ts';
	import { exportAs, importBytes } from '../../lib/editor/files.ts';
	import StyleGrid from '../../lib/components/StyleGrid.svelte';
	import ColourPicker from '../../lib/components/ColourPicker.svelte';
	import RangeSlider from '../../lib/components/RangeSlider.svelte';
	import MiiHead from '../../lib/components/MiiHead.svelte';
	import { EXPRESSIONS } from '@ewanc26/mii/render';
	import MiiSketch from '../../lib/components/MiiSketch.svelte';
	import FeatureTexture from '../../lib/components/FeatureTexture.svelte';
	import FaceLibrary from '../../lib/components/FaceLibrary.svelte';
	import { tintsOf } from '../../lib/library/features.ts';
	import { indexedDbStore, memoryStore, type ArchiveSummary } from '../../lib/library/store.ts';

	import { PALETTES, SKIN, hexOf } from '../../lib/preview/palette.ts';

	// Month names are plain English; the codec stores 1-12, with 0 for not set.
	const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
	const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

	const TABS = [{ id: 'basics', label: 'Basics' }, ...SECTIONS.map(({ id, label }) => ({ id, label }))];
	let tab = $state('basics');
	const section = $derived(SECTIONS.find((s) => s.id === tab));

	let library = $state<ArchiveSummary | undefined>();
	// The face library stays in this browser: IndexedDB where there is one, memory otherwise.
	const libraryStore = typeof indexedDB === 'undefined' ? memoryStore() : indexedDbStore(indexedDB);
	/** Which way the preview's head faces, in degrees. Only for looking: it isn't part of the Mii. */
	let yaw = $state(0);
	/** Whether the preview shows the whole figure or just head and shoulders. Only for looking. */
	let wholeBody = $state(false);
	/** Which expression the real head wears. Only for looking: it isn't part of the Mii. */
	let expression = $state(0);
	const facing = (degrees: number) => ((((Math.round(degrees) + 180) % 360) + 360) % 360) - 180;
	function dragHead(event: PointerEvent) {
		const el = event.currentTarget as HTMLElement;
		if (library && el.hasPointerCapture(event.pointerId)) yaw = facing(yaw + event.movementX * 0.8);
	}
	let mii = $state<Mii>(defaultMii('wiiu'));
	let origin = $state<'editor' | 'file'>('editor');
	// Which saved record each Mii opened this visit belongs to. Kept apart from the undo steps, so
	// undoing past a save still updates that record instead of making a second one.
	let openId = $state(0);
	let records = $state<Record<number, string>>({});
	const editingRkey = $derived(records[openId] ?? null);
	let lastOpenId = 0;

	/** Starts work on a different Mii, saved or not. */
	function startAnother(rkey?: string) {
		openId = ++lastOpenId;
		if (rkey) records[openId] = rkey;
	}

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

	// ─── undo ───────────────────────────────────────────────────────────────────
	type Step = { mii: Mii; openId: number; origin: 'editor' | 'file' };
	let past = $state.raw<Step[]>([]);
	let lastEdit = { path: '', at: 0 };

	/** Remembers the Mii as it is now. Dragging one slider counts as one step. */
	function remember(path = '') {
		const now = Date.now();
		const same = path !== '' && path === lastEdit.path && now - lastEdit.at < 800;
		lastEdit = { path, at: now };
		if (!same) past = [...past.slice(-49), { mii: $state.snapshot(mii) as Mii, openId, origin }];
	}

	function undo() {
		const step = past.at(-1);
		if (!step) return;
		past = past.slice(0, -1);
		({ mii, openId, origin } = step);
		lastEdit = { path: '', at: 0 };
		lossy = [];
		assumptions = [];
		importNotes = [];
		message = null;
	}

	function change(path: string, value: unknown) {
		remember(path);
		setPath(mii, path, value);
	}

	function surprise() {
		remember();
		mii = randomMii($state.snapshot(mii) as Mii);
		message = null;
	}

	/** This Mii with one field swapped, for a style's picture. */
	function withStyle(path: string, value: number): Mii {
		const copy = $state.snapshot(mii) as Mii;
		setPath(copy, path, value);
		return copy;
	}

	function tabKey(event: KeyboardEvent) {
		const at = TABS.findIndex((t) => t.id === tab);
		const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[event.key];
		if (to === undefined) return;
		event.preventDefault();
		pickTab(TABS[(to + TABS.length) % TABS.length].id, true);
	}
	function pickTab(id: string, focus = false) {
		tab = id;
		const el = document.getElementById(`tab-${id}`);
		if (focus) el?.focus();
		el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function switchGeneration(to: Generation) {
		if (to === mii.generation) return;
		remember();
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

	// ─── save step ──────────────────────────────────────────────────────────────

	/** Asks before saving: the Mii as last saved beside the new one, and which sections changed. */
	let saveStep = $state<HTMLDialogElement>();
	const before = $derived.by(() => {
		const entry = editingRkey ? saved.find((s) => s.rkey === editingRkey) : undefined;
		return entry?.mii.ok ? entry.mii.value : undefined;
	});
	const SECTION_OF: Record<string, string> = { face: 'Face', hair: 'Hair', eyebrows: 'Eyebrows', eyes: 'Eyes', nose: 'Nose', mouth: 'Mouth', facialHair: 'Facial hair', glasses: 'Glasses', mole: 'Mole' };
	const changedSections = $derived.by(() => {
		if (!before) return [];
		const now = $state.snapshot(mii) as unknown as Record<string, unknown>;
		const was = before as unknown as Record<string, unknown>;
		const out = new Set<string>();
		for (const key of new Set([...Object.keys(now), ...Object.keys(was)])) {
			if (JSON.stringify(now[key]) !== JSON.stringify(was[key])) out.add(SECTION_OF[key] ?? 'Basics');
		}
		return [...out];
	});
	function askToSave() {
		if (!client || issues.length > 0) return;
		saveStep?.showModal();
	}
	function confirmSave() {
		saveStep?.close();
		save();
	}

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
				records[openId] = made.rkey;
				say('ok', 'Saved as a new Mii.');
			}
			await refresh();
		});

	const saveAsNew = () =>
		guarded(async () => {
			if (!client) return;
			const made = await publish(transportOf(client), $state.snapshot(mii) as Mii, { origin });
			records[openId] = made.rkey;
			say('ok', 'Saved as a new Mii.');
			await refresh();
		});

	function open(entry: StoredCharacter) {
		if (!entry.mii.ok) return say('error', entry.mii.errors[0]?.message ?? 'This record can’t be read.');
		remember();
		mii = entry.mii.value;
		startAnother(entry.rkey);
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
			for (const id of Object.keys(records).map(Number)) if (records[id] === entry.rkey) delete records[id];
			confirmDelete = null;
			say('ok', 'Deleted.');
			await refresh();
		});

	function newMii() {
		remember();
		mii = defaultMii(gen);
		startAnother();
		origin = 'editor';
		lossy = [];
		assumptions = [];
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
		remember();
		mii = result.value.mii;
		startAnother();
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

</script>

<svelte:head>
	<title>Editor — @mii</title>
</svelte:head>

{#snippet picture(of: Mii, view?: string, label?: string)}
	{#if library}
		<!-- A style's picture is small, so it can be drawn smaller. -->
		<MiiHead archive={library.archive} mii={of} {view} {label} whole={wholeBody} yaw={view ? 0 : yaw} expression={view ? 0 : expression} sizes={view ? [256, 512] : undefined} />
	{:else}
		<MiiSketch mii={of} {view} {label} whole={wholeBody} />
	{/if}
{/snippet}

{#snippet slider(path: string, label: string)}
	{@const present = hasField(gen, path)}
	<RangeSlider
		{label}
		value={present ? (getPath(mii, path) as number) : undefined}
		min={present ? range(path).min : 0}
		max={present ? range(path).max : 1}
		fallback={present ? range(path).default : undefined}
		disabled={!present}
		note={`Not in the ${gen === 'wii' ? 'Wii' : 'Wii U'} format.`}
		oninput={(v) => change(path, v)}
	/>
{/snippet}

{#snippet colour(path: string, label: string)}
	<ColourPicker {label} value={getPath(mii, path) as number} max={range(path).max} swatches={PALETTES[path]} onpick={(v) => change(path, v)} />
{/snippet}

<main>
	<header class="top">
		<div>
			<a href={resolve('/')} class="back"><ArrowLeft size={14} /> Back</a>
			<h1>Mii editor</h1>
		</div>
		<div class="tools">
			<button type="button" class="btn" onclick={undo} disabled={past.length === 0}><Undo2 size={16} /> Undo</button>
			<button type="button" class="btn" onclick={surprise}><Dices size={16} /> Randomise</button>
			<button type="button" class="btn" onclick={newMii} disabled={busy}><FilePlus size={16} /> New</button>
			{#if client}
				<button type="button" class="btn primary" onclick={askToSave} disabled={busy || issues.length > 0}><Save size={16} /> {editingRkey ? 'Save changes' : 'Save'}</button>
			{/if}
		</div>
	</header>

	{#if message}
		<p class="message {message.kind}" role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>
	{/if}
	{#if issues.length}
		<p class="message error" role="alert">Can’t save or export yet: {issues[0].message}</p>
	{/if}

	<div class="layout">
		<aside>
			<figure class="stage">
				<!-- Dragging is a shortcut for the slider below it. -->
				<div
					class="portrait"
					class:turns={library}
					role="presentation"
					onpointerdown={(e) => library && e.currentTarget.setPointerCapture(e.pointerId)}
					onpointermove={dragHead}
				>{@render picture(mii, undefined, `${library ? 'Preview' : 'Simplified preview'} of ${mii.name || 'this Mii'}`)}</div>
				<figcaption>
					<div class="who">
						<strong>{mii.name || '(unnamed)'}</strong>
						<span>{library ? 'Real head, simplified body' : 'Simplified preview'}</span>
					</div>
					<div class="views" role="radiogroup" aria-label="Show">
						<label class:on={!wholeBody}><input type="radio" name="view" checked={!wholeBody} onchange={() => (wholeBody = false)} /> Head</label>
						<label class:on={wholeBody}><input type="radio" name="view" checked={wholeBody} onchange={() => (wholeBody = true)} /> Whole body</label>
					</div>
					{#if library}
						<div class="look">
							<label for="expression">Expression</label>
							<select id="expression" bind:value={expression}>
								{#each EXPRESSIONS as look, i (i)}<option value={i}>{look.name}</option>{/each}
							</select>
						</div>
						<div class="look turn">
							<label for="turn-head">Turn head</label>
							<input id="turn-head" type="range" min="-180" max="180" step="5" value={yaw} aria-valuetext={`${yaw} degrees`} oninput={(e) => (yaw = Number(e.currentTarget.value))} />
							<button type="button" onclick={() => (yaw = 0)} disabled={yaw === 0} aria-label="Face forward">Reset</button>
						</div>
					{/if}
				</figcaption>
			</figure>
			<fieldset class="gen">
				<legend>Console</legend>
				<label class:on={gen === 'wii'}><input type="radio" name="generation" checked={gen === 'wii'} onchange={() => switchGeneration('wii')} /> Wii</label>
				<label class:on={gen === 'wiiu'}><input type="radio" name="generation" checked={gen === 'wiiu'} onchange={() => switchGeneration('wiiu')} /> Wii U</label>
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
		</aside>

		<div class="edit">
			<div class="tabs" role="tablist" aria-label="Editor sections">
				{#each TABS as t (t.id)}
					<button type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="panel" tabindex={tab === t.id ? 0 : -1} onclick={() => pickTab(t.id)} onkeydown={tabKey}>{t.label}</button>
				{/each}
			</div>

			<div class="panel" id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
				{#if !section}
					<div class="fields">
						<label class="text"><span>Name <span class="count">{mii.name.length}/10</span></span>
							<input maxlength="10" value={mii.name} oninput={(e) => change('name', e.currentTarget.value)} />
						</label>
						<label class="text"><span>Creator <span class="count">{mii.creatorName.length}/10</span></span>
							<input maxlength="10" value={mii.creatorName} oninput={(e) => change('creatorName', e.currentTarget.value)} />
						</label>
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
					</div>
					<div class="choices">
						<fieldset class="inline">
							<legend>Sex</legend>
							<label><input type="radio" name="sex" checked={mii.sex === 'male'} onchange={() => change('sex', 'male')} /> Male</label>
							<label><input type="radio" name="sex" checked={mii.sex === 'female'} onchange={() => change('sex', 'female')} /> Female</label>
						</fieldset>
						<label class="check"><input type="checkbox" checked={mii.favourite} onchange={(e) => change('favourite', e.currentTarget.checked)} /> Favourite</label>
					</div>
					{@render colour('favouriteColour', 'Favourite colour')}
					{#each BASIC_SLIDERS as s (s.path)}{@render slider(s.path, s.label)}{/each}
				{:else}
					{#key section.id}
						<div class="part" class:split={section.grid || section.choices}>
							{#if section.grid}
								{@const { part, path } = section.grid}
								<StyleGrid
									label={`${section.label.replace(/s$/, '')} style`}
									grid={gridFor(part, gen)}
									value={getPath(mii, path) as number}
									disabledAbove={gen === 'wii' ? wiiStyleMax(part) : undefined}
									onpick={(id) => change(path, id)}
								>
									{#snippet preview(id)}
										{#if library && part !== 'face' && part !== 'hair'}
											<FeatureTexture archive={library.archive} {part} style={id} tints={tintsOf(mii)} skin={hexOf(SKIN, mii.face.skin)}><MiiSketch mii={withStyle(path, id)} view={section.crop} /></FeatureTexture>
										{:else}{@render picture(withStyle(path, id), section.crop)}{/if}
									{/snippet}
								</StyleGrid>
							{:else if section.choices}
								<div class="stack">
									{#each section.choices as c (c.path)}
										<StyleGrid label={c.label} grid={shortGrid(c.path, gen)} value={getPath(mii, c.path) as number} onpick={(id) => change(c.path, id)}>
											{#snippet preview(id)}{@render picture(withStyle(c.path, id), section.crop)}{/snippet}
										</StyleGrid>
									{/each}
								</div>
							{/if}
							<div class="stack">
								{#if section.colour}{@render colour(section.colour.path, section.colour.label)}{/if}
								{#each section.toggles ?? [] as t (t.path)}
									<label class="check"><input type="checkbox" checked={Boolean(getPath(mii, t.path))} onchange={(e) => change(t.path, e.currentTarget.checked)} /> {t.label}</label>
								{/each}
								{#each section.sliders as s (s.path)}{@render slider(s.path, s.label)}{/each}
								{#if section.id === 'face' && (!library || gen === 'wii')}<p class="hint">{gen === 'wii' ? 'The facial feature is' : 'Wrinkles and makeup are'} saved but not drawn in the preview.</p>{/if}
							</div>
						</div>
					{/key}
				{/if}
			</div>
		</div>
	</div>

	<div class="lower">
		<section class="account">
			<h2>Your Miis</h2>
			{#if !client}
				<StepCard eyebrow="Sign in" title="Sign in to ATProto" description="Needed to save, list and delete your Miis. You can keep editing without it.">
					<SignInForm tool="@mii" bind:handle loading={signingIn} error={authError} onsubmit={handleSignIn} />
				</StepCard>
			{:else}
				{#if editingRkey}
					<button type="button" class="btn copy" onclick={saveAsNew} disabled={busy || issues.length > 0}>Save as a copy</button>
				{/if}
				{#if saved.length === 0}
					<p class="hint">Nothing saved yet. Press Save at the top to keep this Mii in your account.</p>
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

		<section class="card">
			<h2>Files</h2>
			<p class="hint">Move a Mii to or from a console or another tool. Your console’s ID and MAC address are dropped on import.</p>
			<div class="row">
				<label class="btn"><Upload size={16} /> Import<input class="file" type="file" accept=".rcd,.ffsd" onchange={onFile} aria-label="Import a .rcd or .ffsd file" /></label>
				<button type="button" class="btn" onclick={() => download('rcd')} disabled={issues.length > 0}><Download size={16} /> .rcd (Wii)</button>
				<button type="button" class="btn" onclick={() => download('ffsd')} disabled={issues.length > 0}><Download size={16} /> .ffsd (Wii U)</button>
			</div>
			<p class="hint">Pretendo Network IDs can’t be imported. <a href={resolve('/about')}>Why, and what else is missing</a>.</p>
		</section>

		<div class="library-card">
			<FaceLibrary store={libraryStore} onchange={(next) => (library = next)} />
		</div>
	</div>
</main>

<dialog class="save-step" bind:this={saveStep} aria-labelledby="save-step-title" onclick={(e) => e.target === saveStep && saveStep?.close()}>
	<h2 id="save-step-title">{before ? 'Save these changes?' : 'Save this Mii?'}</h2>
	<div class="compare">
		{#if before}
			<figure>
				<div class="face">
					{#if library}<MiiHead archive={library.archive} mii={before} label={`${before.name || 'Mii'} as last saved`} expression={3} sizes={[256, 512]} />{:else}<MiiSketch mii={before} label={`${before.name || 'Mii'} as last saved`} />{/if}
				</div>
				<figcaption>Before</figcaption>
			</figure>
			<span class="arrow" aria-hidden="true">→</span>
		{/if}
		<figure>
			<div class="face">
				{#if library}<MiiHead archive={library.archive} mii={mii} label={`${mii.name || 'Mii'} as it will be saved`} expression={1} sizes={[256, 512]} />{:else}<MiiSketch {mii} label={`${mii.name || 'Mii'} as it will be saved`} />{/if}
			</div>
			<figcaption>{before ? 'After' : mii.name || 'New Mii'}</figcaption>
		</figure>
	</div>
	<p class="what">
		{#if !before}It will be a new record in your account.{:else if changedSections.length}Changed: {changedSections.join(', ')}.{:else}Nothing has changed since it was last saved.{/if}
	</p>
	<div class="row end">
		<button type="button" class="btn" onclick={() => saveStep?.close()}>Keep editing</button>
		<button type="button" class="btn primary" onclick={confirmSave} disabled={busy}><Save size={16} /> {before ? 'Save changes' : 'Save'}</button>
	</div>
</dialog>

<style>
	main {
		/* The site header floats over the page, so sticky parts stop beneath it. */
		--below-header: 4.25rem;
		max-width: 76rem;
		margin: 0 auto;
		padding: 1.25rem 1rem 3rem;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.9rem;
		color: var(--text-muted);
		text-decoration: none;
	}
	h1 {
		font-size: 1.75rem;
		font-weight: 600;
		line-height: 1.2;
	}
	h2 {
		font-size: 1.1rem;
		font-weight: 600;
	}
	.tools,
	.row {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.layout {
		display: grid;
		grid-template-columns: clamp(19rem, 32vw, 27rem) minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	aside {
		display: grid;
		gap: 0.75rem;
		position: sticky;
		top: var(--below-header);
	}
	.stage {
		margin: 0;
		overflow: hidden;
		border: 1px solid var(--border);
		border-radius: 1rem;
		background: var(--surface);
	}
	.portrait {
		aspect-ratio: 432 / 472;
		/* Short windows keep the whole preview column, controls included, in view. */
		max-height: calc(100dvh - var(--below-header, 5rem) - 16.5rem);
		width: 100%;
		background: linear-gradient(#cfe9f7, #f4fafd);
	}
	.turns {
		cursor: grab;
		touch-action: pan-y;
		user-select: none;
	}
	.turns:active {
		cursor: grabbing;
	}
	.stage figcaption {
		display: grid;
		gap: 0.6rem;
		padding: 0.75rem 0.9rem 0.9rem;
		font-size: 0.8rem;
		color: var(--text-muted);
	}
	.who {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.stage strong {
		font-size: 1.1rem;
		color: var(--text);
		overflow-wrap: anywhere;
	}
	.views {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.25rem;
		padding: 0.2rem;
		border: 1px solid var(--border);
		border-radius: 0.6rem;
		background: var(--bg, transparent);
	}
	.views label {
		position: relative;
		padding: 0.35rem;
		text-align: center;
		border-radius: 0.45rem;
		cursor: pointer;
		color: var(--text-muted);
	}
	.views label.on {
		background: var(--surface-2);
		color: var(--accent-bright);
	}
	.views input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
	}
	.views label:has(input:focus-visible) {
		outline: 2px solid var(--accent-bright);
	}
	.look {
		display: grid;
		grid-template-columns: 5.5rem minmax(0, 1fr);
		align-items: center;
		gap: 0.6rem;
	}
	.look.turn {
		grid-template-columns: 5.5rem minmax(0, 1fr) auto;
	}
	.look select {
		min-height: 2.1rem;
		padding: 0 0.5rem;
		font-size: 0.85rem;
	}
	.look input[type='range'] {
		min-width: 0;
		height: 2rem;
		accent-color: var(--accent);
	}
	.look button {
		min-height: 2rem;
		padding: 0 0.6rem;
		border: 1px solid var(--border);
		border-radius: 0.4rem;
		color: var(--text);
		cursor: pointer;
	}
	.look button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.edit input[type='checkbox'],
	.edit input[type='radio'] {
		width: 1.05rem;
		height: 1.05rem;
		accent-color: var(--accent);
	}
	.gen {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.25rem;
		padding: 0.25rem;
		border: 1px solid var(--border);
		border-radius: 0.75rem;
		background: var(--surface);
	}
	.gen legend {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.gen label {
		position: relative;
		padding: 0.5rem;
		text-align: center;
		border-radius: 0.5rem;
		cursor: pointer;
		color: var(--text-muted);
	}
	.gen label.on {
		background: var(--surface-2);
		color: var(--accent-bright);
	}
	.gen input,
	.file {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
	}
	.gen label:focus-within {
		outline: 2px solid var(--accent-bright);
	}
	.edit,
	.account,
	.card,
	.library-card {
		min-width: 0;
	}
	.edit {
		border: 1px solid var(--border);
		border-radius: 1rem;
		background: var(--surface);
		overflow: hidden;
	}
	.tabs {
		display: flex;
		overflow-x: auto;
		border-bottom: 1px solid var(--border);
		scrollbar-width: thin;
	}
	.tabs button {
		flex: 1 0 auto;
		min-height: 2.9rem;
		/* Tight enough that every section fits beside the preview on a laptop; narrower screens scroll. */
		padding: 0 clamp(0.4rem, 0.75vw, 0.85rem);
		font-size: 0.92rem;
		color: var(--text-muted);
		border-bottom: 3px solid transparent;
		cursor: pointer;
		white-space: nowrap;
	}
	.tabs button:hover {
		color: var(--text);
		background: var(--surface-2);
	}
	.tabs button[aria-selected='true'] {
		color: var(--accent-bright);
		border-bottom-color: var(--accent);
	}
	.tabs button:focus-visible {
		outline-offset: -3px;
	}
	.panel {
		display: grid;
		gap: 1.1rem;
		padding: 1.1rem;
	}
	.part,
	.stack {
		display: grid;
		gap: 1.1rem;
		align-content: start;
		min-width: 0;
	}
	.part.split {
		grid-template-columns: minmax(0, 27rem) minmax(0, 1fr);
		gap: 1.75rem;
	}
	.fields {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.9rem;
	}
	.text {
		display: grid;
		gap: 0.3rem;
		font-size: 0.9rem;
		color: var(--text-muted);
	}
	.text > span {
		display: flex;
		justify-content: space-between;
	}
	.count {
		font-family: var(--font-mono);
		font-size: 0.75rem;
	}
	.text input,
	select {
		width: 100%;
		min-height: 2.6rem;
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		padding: 0.4rem 0.7rem;
		font-size: 1rem;
	}
	.choices,
	.inline {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem 1.25rem;
	}
	.inline legend {
		float: left;
		margin-right: 1rem;
		font-size: 0.9rem;
		color: var(--text-muted);
	}
	.inline label,
	.check {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 2rem;
	}
	input[type='radio'],
	input[type='checkbox'] {
		accent-color: var(--accent);
	}
	.lower {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
		gap: 1rem;
		align-items: start;
	}
	.account,
	.card {
		display: grid;
		gap: 0.75rem;
	}
	.card {
		padding: 0.9rem;
		border: 1px solid var(--border);
		border-radius: 1rem;
		background: var(--surface);
	}
	.library-card {
		display: grid;
		gap: 0.75rem;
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
	.save-step {
		/* The page's reset takes away a dialog's own centring. */
		margin: auto;
		width: min(34rem, calc(100vw - 2rem));
		padding: 1.25rem;
		border: 1px solid var(--border);
		border-radius: 1rem;
		background: var(--surface);
		color: var(--text);
	}
	.save-step::backdrop {
		background: rgb(0 0 0 / 0.55);
	}
	.save-step h2 {
		margin: 0 0 1rem;
		font-size: 1.2rem;
	}
	.compare {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
	}
	.compare figure {
		flex: 1 1 0;
		max-width: 13rem;
		margin: 0;
		text-align: center;
	}
	.compare .face {
		aspect-ratio: 432 / 472;
		overflow: hidden;
		border-radius: 0.75rem;
		background: linear-gradient(#cfe9f7, #f4fafd);
	}
	.compare figcaption {
		margin-top: 0.4rem;
		font-size: 0.85rem;
		color: var(--text-muted);
	}
	.compare .arrow {
		font-size: 1.5rem;
		color: var(--accent-bright);
	}
	.save-step .what {
		margin: 1rem 0;
		color: var(--text-muted);
	}
	.row.end {
		justify-content: flex-end;
	}
	.btn {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.6rem;
	}
	.btn:hover:not(:disabled) {
		border-color: var(--accent);
	}
	.copy {
		justify-self: start;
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
	@media (max-width: 64rem) {
		.part.split {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 52rem) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
		/* On a phone the portrait stays in view above the controls, small enough to leave room. */
		aside {
			display: contents;
		}
		.stage {
			position: sticky;
			top: var(--below-header);
			z-index: 2;
			display: flex;
			align-items: center;
			box-shadow: 0 6px 16px rgb(0 0 0 / 0.4);
		}
		.portrait {
			flex: none;
			height: 9.5rem;
		}
		/* Kept short so the sticky preview leaves room: dragging the picture still turns the head. */
		.stage figcaption {
			flex: 1;
			gap: 0.45rem;
			padding: 0.6rem;
		}
		.look.turn,
		.who span {
			display: none;
		}
		.look {
			grid-template-columns: minmax(0, 1fr);
			gap: 0.2rem;
		}
	}
	@media (max-width: 30rem) {
		.fields {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
