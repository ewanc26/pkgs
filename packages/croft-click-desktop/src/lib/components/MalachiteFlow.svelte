<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import {
		ArrowLeft,
		ArrowRight,
		Clipboard,
		FileText,
		FolderOpen,
		RotateCcw,
		Save,
		Trash2
	} from '@lucide/svelte';
	import { RunLog, RunProgress } from '@ewanc26/landing-ui';
	import type {
		LogEntry as CoreLogEntry,
		PermitWaitInfo,
		PublishProgress
	} from '@ewanc26/croft-click-core';
	import malachiteIcon from '../assets/tools/malachite.svg';
	import { buildDiagnostics, describeError, type UiError } from '../diagnostics/report';
	import {
		copyToClipboard,
		openExternalUrl,
		pickLastFmFile,
		pickSpotifyFiles,
		readDroppedExportFiles,
		saveLogFile,
		type MalachiteSource
	} from '../files/read';
	import { cancelSignIn, signIn, type DesktopSession } from '../oauth/client';
	import { runMalachiteImport, type MalachiteImportResult } from '../malachite/import';
	import {
		clearImportState,
		importFingerprint,
		loadSavedImportState,
		saveImportState,
		type SavedImportState
	} from '../malachite/state';
	import ErrorPanel from './ErrorPanel.svelte';
	import SignInPanel from './SignInPanel.svelte';

	interface AppInfo {
		version: string;
		os: string;
		arch: string;
	}

	let {
		session,
		appInfo,
		onsignedin,
		onback,
		onbusychange
	}: {
		session: DesktopSession | null;
		appInfo: AppInfo;
		onsignedin: (session: DesktopSession) => void;
		onback: () => void;
		onbusychange: (busy: boolean) => void;
	} = $props();

	type Step = 'signin' | 'source' | 'files' | 'options' | 'run' | 'done';

	let step = $state<Step>(untrack(() => (session ? 'source' : 'signin')));
	let headingEl = $state<HTMLElement | null>(null);
	let previousStep = '';
	let busy = false;

	let source = $state<MalachiteSource>('lastfm');
	let files = $state.raw<File[]>([]);
	let dryRun = $state(false);
	let reverseOrder = $state(false);
	let fresh = $state(false);
	let rocksky = $state(false);
	let dangerZone = $state(false);

	let signInBusy = $state(false);
	let signInWaiting = $state(false);
	let signInAuthUrl = $state<string | null>(null);
	let signInError = $state.raw<UiError | null>(null);
	let signInDiagnostics = $state('');
	let signInInfo = $state('');

	let dragging = $state(false);
	let fileError = $state.raw<UiError | null>(null);
	let fileDiagnostics = $state('');
	let savedState = $state.raw<SavedImportState | null>(null);

	let running = $state(false);
	let stopRequested = $state(false);
	let logs = $state<CoreLogEntry[]>([]);
	let progress = $state<PublishProgress | null>(null);
	let waiting = $state<PermitWaitInfo | null>(null);
	let result = $state.raw<MalachiteImportResult | null>(null);
	let runError = $state.raw<UiError | null>(null);
	let runDiagnostics = $state('');
	let logCopyState = $state<'idle' | 'copied' | 'failed'>('idle');
	let logSaveState = $state<'idle' | 'saved' | 'failed'>('idle');
	let logError = $state.raw<UiError | null>(null);
	let logErrorDiagnostics = $state('');
	let now = $state(Date.now());
	let retryRequested = false;

	const stepLabels = ['Sign in', 'Export', 'Options', 'Import'];
	const stepIndex = $derived.by(() => {
		if (step === 'signin') return 0;
		if (step === 'source' || step === 'files') return 1;
		if (step === 'options') return 2;
		return 3;
	});

	const fingerprint = $derived(
		importFingerprint(source, { reverseOrder, fresh, dryRun, rocksky }, files)
	);
	const savedMatches = $derived(
		savedState !== null &&
			!savedState.completed &&
			files.length > 0 &&
			savedState.fingerprint === fingerprint
	);

	const waitingSeconds = $derived(
		waiting ? Math.max(0, Math.ceil((waiting.resumeAt - now) / 1000)) : 0
	);
	const waitingCountdown = $derived.by(() => {
		const seconds = waitingSeconds;
		const h = Math.floor(seconds / 3600);
		const m = Math.floor((seconds % 3600) / 60);
		const s = String(seconds % 60).padStart(2, '0');
		return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
	});
	const waitingResumeTime = $derived.by(() => {
		if (!waiting) return '';
		const at = new Date(waiting.resumeAt);
		const time = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
		return at.toDateString() === new Date(now).toDateString()
			? time
			: `${at.toLocaleDateString(undefined, { weekday: 'long' })} ${time}`;
	});

	$effect(() => {
		if (!savedState) savedState = loadSavedImportState();
	});

	$effect(() => {
		const current = step;
		if (current === previousStep) return;
		previousStep = current;
		const id = requestAnimationFrame(() => headingEl?.focus({ preventScroll: false }));
		return () => cancelAnimationFrame(id);
	});

	$effect(() => {
		if (!waiting) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 500);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (step !== 'files') return;
		let disposed = false;
		let unlisten: (() => void) | undefined;
		void (async () => {
			try {
				const webview = getCurrentWebview();
				const off = await webview.onDragDropEvent((event) => {
					if (disposed) return;
					const payload = event.payload;
					if (payload.type === 'enter' || payload.type === 'over') {
						dragging = true;
					} else if (payload.type === 'drop') {
						dragging = false;
						void handleDroppedPaths(payload.paths);
					} else {
						dragging = false;
					}
				});
				if (disposed) off();
				else unlisten = off;
			} catch {
				// Not running under Tauri (for example plain browser preview).
			}
		})();
		return () => {
			disposed = true;
			unlisten?.();
			dragging = false;
		};
	});

	$effect(() => {
		if (step === 'options' || step === 'source' || step === 'files') {
			savedState = loadSavedImportState();
		}
	});

	onDestroy(() => {
		if (busy) onbusychange(false);
	});

	function setBusy(value: boolean): void {
		busy = value;
		onbusychange(value);
	}

	function platformLabel(): string {
		return [appInfo.os, appInfo.arch].filter(Boolean).join(' ') || 'unknown';
	}

	function focusHeading(): void {
		requestAnimationFrame(() => headingEl?.focus());
	}

	function makeError(error: unknown, contextStep: string): { error: UiError; diagnostics: string } {
		return {
			error: describeError(error, 'Malachite'),
			diagnostics: buildDiagnostics({
				appVersion: appInfo.version,
				platform: platformLabel(),
				tool: 'malachite',
				step: contextStep,
				error
			})
		};
	}

	function setFileError(error: unknown, contextStep: string): void {
		const next = makeError(error, contextStep);
		fileError = next.error;
		fileDiagnostics = next.diagnostics;
	}

	function formatBytes(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	function formatPercent(part: number, total: number): string {
		if (total <= 0) return '0%';
		return `${Math.min(100, (part / total) * 100).toFixed(0)}%`;
	}

	async function handleSignIn(identifier: string): Promise<void> {
		signInBusy = true;
		signInWaiting = false;
		signInAuthUrl = null;
		signInError = null;
		signInInfo = '';
		try {
			const next = await signIn(identifier, {
				onAuthUrl: (url) => {
					signInAuthUrl = url;
					signInWaiting = true;
				}
			});
			onsignedin(next);
			step = 'source';
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (/cancelled/i.test(message)) {
				signInInfo = 'Sign-in was cancelled. You can try again when you are ready.';
				signInError = null;
			} else {
				const next = makeError(error, 'sign-in');
				signInError = next.error;
				signInDiagnostics = next.diagnostics;
			}
		} finally {
			signInBusy = false;
			signInWaiting = false;
			signInAuthUrl = null;
		}
	}

	async function handleOpenAuthUrl(): Promise<void> {
		if (!signInAuthUrl) return;
		try {
			await openExternalUrl(signInAuthUrl);
		} catch (error) {
			const next = makeError(error, 'open sign-in page');
			signInError = next.error;
			signInDiagnostics = next.diagnostics;
		}
	}

	async function handleCancelSignIn(): Promise<void> {
		try {
			await cancelSignIn();
		} catch {
			// The pending sign-in attempt will surface its own error if needed.
		}
	}

	function selectSource(nextSource: MalachiteSource): void {
		if (source !== nextSource) {
			source = nextSource;
			files = [];
			fileError = null;
		}
		step = 'files';
		focusHeading();
	}

	async function chooseLastFm(): Promise<void> {
		fileError = null;
		try {
			const picked = await pickLastFmFile();
			if (picked.length > 0) files = picked;
		} catch (error) {
			setFileError(error, 'choose export file');
		}
	}

	async function chooseSpotify(mode: 'files' | 'folder'): Promise<void> {
		fileError = null;
		try {
			const picked = await pickSpotifyFiles(mode);
			if (picked.length > 0) files = picked;
			else if (mode === 'folder') {
				const next = makeError(
					new Error('No matching Spotify JSON export files were found in that folder.'),
					'choose export folder'
				);
				fileError = next.error;
				fileDiagnostics = next.diagnostics;
			}
		} catch (error) {
			setFileError(error, 'choose export files');
		}
	}

	async function handleDroppedPaths(paths: string[]): Promise<void> {
		if (step !== 'files' || paths.length === 0) return;
		fileError = null;
		try {
			const dropped = await readDroppedExportFiles(paths, source);
			if (dropped.length === 0) {
				const next = makeError(
					new Error(
						`No ${source === 'lastfm' ? 'CSV' : 'JSON'} export files were found in what you dropped.`
					),
					'drop export files'
				);
				fileError = next.error;
				fileDiagnostics = next.diagnostics;
				return;
			}
			files = source === 'lastfm' ? dropped.slice(0, 1) : dropped;
		} catch (error) {
			setFileError(error, 'read dropped files');
		}
	}

	function clearFiles(): void {
		files = [];
		fileError = null;
		fileDiagnostics = '';
	}

	function backToSource(): void {
		fileError = null;
		step = 'source';
		focusHeading();
	}

	function goToOptions(): void {
		if (files.length === 0) return;
		savedState = loadSavedImportState();
		step = 'options';
		focusHeading();
	}

	function dismissSavedState(): void {
		clearImportState();
		savedState = null;
	}

	function addLog(level: CoreLogEntry['level'], message: string): void {
		logs = [...logs, { level, message, timestamp: Date.now() }];
	}

	function buildLogText(): string {
		return logs
			.map((entry) => {
				const timestamp = new Date(entry.timestamp).toLocaleTimeString();
				return entry.level === 'section'
					? `== ${entry.message} ==`
					: `[${timestamp}] ${entry.message}`;
			})
			.join('\n');
	}

	async function copyLog(): Promise<void> {
		const ok = await copyToClipboard(buildLogText());
		logCopyState = ok ? 'copied' : 'failed';
		setTimeout(() => {
			if (logCopyState === 'copied' || logCopyState === 'failed') logCopyState = 'idle';
		}, 3000);
	}

	async function saveLog(): Promise<void> {
		logError = null;
		try {
			const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
			await saveLogFile(buildLogText(), `malachite-log-${stamp}.txt`);
			logSaveState = 'saved';
			setTimeout(() => {
				if (logSaveState === 'saved') logSaveState = 'idle';
			}, 3000);
		} catch (error) {
			const next = makeError(error, 'save log');
			logError = next.error;
			logErrorDiagnostics = next.diagnostics;
		}
	}

	function requestStop(): void {
		if (stopRequested) return;
		stopRequested = true;
		addLog('warn', 'Stopping cleanly after the batch in progress finishes...');
	}

	async function startRun(): Promise<void> {
		if (!session || files.length === 0) return;
		if (fresh && savedState) {
			clearImportState();
			savedState = null;
		}
		step = 'run';
		running = true;
		stopRequested = false;
		progress = null;
		waiting = null;
		result = null;
		runError = null;
		runDiagnostics = '';
		logs = [];
		logCopyState = 'idle';
		logSaveState = 'idle';
		logError = null;
		logErrorDiagnostics = '';
		retryRequested = false;
		setBusy(true);
		focusHeading();

		const fingerprintValue = importFingerprint(
			source,
			{ reverseOrder, fresh, dryRun, rocksky },
			files
		);
		let saved: SavedImportState = {
			source,
			recordsProcessed: 0,
			totalRecords: 0,
			successCount: 0,
			errorCount: 0,
			fingerprint: fingerprintValue,
			updatedAt: Date.now(),
			completed: false
		};
		if (!dryRun) {
			saveImportState(saved);
			savedState = saved;
		}
		let lastProgress: PublishProgress | null = null;

		try {
			const outcome = await runMalachiteImport(
				session.client,
				source,
				files,
				{ dryRun, reverseOrder, fresh, rocksky, dangerZone },
				{
					onLog: addLog,
					onProgress: (nextProgress) => {
						progress = nextProgress;
						lastProgress = nextProgress;
						if (!dryRun) {
							saved = {
								...saved,
								recordsProcessed: nextProgress.recordsProcessed,
								totalRecords: nextProgress.totalRecords,
								successCount: nextProgress.successCount,
								errorCount: nextProgress.errorCount,
								updatedAt: Date.now(),
								completed: false
							};
							saveImportState(saved);
							savedState = saved;
						}
					},
					onWaiting: (nextWaiting) => {
						waiting = nextWaiting;
					},
					isCancelled: () => stopRequested,
					retryNow: () => {
						if (retryRequested) {
							retryRequested = false;
							return true;
						}
						return false;
					}
				}
			);
			result = outcome;
			const seenProgress = lastProgress as PublishProgress | null;
			if (!dryRun) {
				const completed =
					!outcome.cancelled && outcome.errorCount === 0 && outcome.rockskyErrorCount === 0;
				if (completed) {
					clearImportState();
					savedState = null;
				} else {
					saved = {
						...saved,
						recordsProcessed: outcome.successCount,
						totalRecords: Math.max(outcome.queuedRecords, seenProgress?.totalRecords ?? 0),
						successCount: outcome.successCount,
						errorCount: outcome.errorCount,
						updatedAt: Date.now(),
						completed: false
					};
					saveImportState(saved);
					savedState = saved;
				}
			}
		} catch (error) {
			addLog('error', error instanceof Error ? error.message : String(error));
			const next = makeError(error, 'import');
			runError = next.error;
			runDiagnostics = next.diagnostics;
			const seenProgress = lastProgress as PublishProgress | null;
			if (!dryRun) {
				saved = {
					...saved,
					recordsProcessed: seenProgress?.recordsProcessed ?? saved.recordsProcessed,
					totalRecords: seenProgress?.totalRecords ?? saved.totalRecords,
					updatedAt: Date.now(),
					completed: false
				};
				saveImportState(saved);
				savedState = saved;
			}
		} finally {
			running = false;
			waiting = null;
			setBusy(false);
			step = 'done';
		}
	}

	function resetForAnother(): void {
		files = [];
		logs = [];
		progress = null;
		result = null;
		runError = null;
		runDiagnostics = '';
		logError = null;
		logErrorDiagnostics = '';
		stopRequested = false;
		savedState = loadSavedImportState();
		step = 'source';
		focusHeading();
	}

	function backToOptions(): void {
		result = null;
		runError = null;
		runDiagnostics = '';
		step = 'options';
		focusHeading();
	}

	function backToFiles(): void {
		step = 'files';
		focusHeading();
	}

	function backToTools(): void {
		if (running) return;
		onback();
	}
</script>

<div class="flow">
	<div class="flow-top">
		<button
			type="button"
			class="back-btn inline-flex items-center gap-1"
			onclick={backToTools}
			disabled={running}
		>
			<ArrowLeft size={13} aria-hidden="true" /> All tools
		</button>
		<div class="flow-brand">
			<img src={malachiteIcon} alt="" width="30" height="30" />
			<div>
				<p class="eyebrow">Malachite</p>
				<p class="flow-tagline">Import Last.fm or Spotify history to Teal</p>
			</div>
		</div>
	</div>

	{#if step !== 'signin'}
		<nav class="flow-steps" aria-label="Import progress">
			<ol>
				{#each stepLabels as label, index}
					<li
						class:done={index < stepIndex}
						class:active={index === stepIndex}
						aria-current={index === stepIndex ? 'step' : undefined}
					>
						<span class="flow-step-dot" aria-hidden="true"
							>{index < stepIndex ? '✓' : index + 1}</span
						>
						<span class="flow-step-label">{label}</span>
					</li>
				{/each}
			</ol>
		</nav>
	{/if}

	{#if step === 'signin'}
		<section class="card-section" aria-labelledby="flow-heading">
			<h2 id="flow-heading" class="section-title" tabindex="-1" bind:this={headingEl}>
				Sign in to your account
			</h2>
			<p class="section-sub">
				Sign in once with your handle. The same session works across every tool in this app.
			</p>
			<SignInPanel
				tool="Malachite"
				signingIn={signInBusy}
				waiting={signInWaiting}
				authUrl={signInAuthUrl}
				error={signInError}
				diagnostics={signInDiagnostics}
				info={signInInfo}
				onsignin={handleSignIn}
				onopenurl={handleOpenAuthUrl}
				oncancel={handleCancelSignIn}
			/>
		</section>
	{:else if step === 'source'}
		<section class="card-section" aria-labelledby="flow-heading">
			<p class="step-eyebrow">01 · Export</p>
			<h2 id="flow-heading" class="section-title" tabindex="-1" bind:this={headingEl}>
				Choose where your listening history comes from
			</h2>
			<p class="section-sub">
				Pick the export you have saved on this computer. Nothing is uploaded anywhere except the
				records you choose to write to your own Teal account.
			</p>

			<div class="source-grid" role="radiogroup" aria-label="Export source">
				<label class="source-card" class:selected={source === 'lastfm'}>
					<input
						type="radio"
						name="malachite-source"
						value="lastfm"
						bind:group={source}
						onchange={() => clearFiles()}
					/>
					<span class="source-radio" aria-hidden="true"></span>
					<span class="source-copy">
						<span class="source-name">Last.fm</span>
						<span class="source-desc">A CSV export of your scrobbles from Last.fm.</span>
					</span>
				</label>
				<label class="source-card" class:selected={source === 'spotify'}>
					<input
						type="radio"
						name="malachite-source"
						value="spotify"
						bind:group={source}
						onchange={() => clearFiles()}
					/>
					<span class="source-radio" aria-hidden="true"></span>
					<span class="source-copy">
						<span class="source-name">Spotify</span>
						<span class="source-desc"
							>One or more StreamingHistory JSON files from your Spotify data export.</span
						>
					</span>
				</label>
			</div>

			<div class="step-actions">
				<button type="button" class="btn-primary compact" onclick={() => selectSource(source)}>
					Continue <ArrowRight size={13} aria-hidden="true" />
				</button>
			</div>
		</section>
	{:else if step === 'files'}
		<section class="card-section" aria-labelledby="flow-heading">
			<button type="button" class="back-btn inline-flex items-center gap-1" onclick={backToSource}>
				<ArrowLeft size={13} aria-hidden="true" /> Back
			</button>
			<p class="step-eyebrow">01 · Export</p>
			<h2 id="flow-heading" class="section-title" tabindex="-1" bind:this={headingEl}>
				{source === 'lastfm'
					? 'Choose your Last.fm CSV export'
					: 'Choose your Spotify export files'}
			</h2>
			<p class="section-sub">
				{#if source === 'lastfm'}
					Use the file picker or drag the CSV onto this window. The export is read on this computer.
				{:else}
					Use the pickers or drag files or a folder onto this window. Only StreamingHistory JSON
					files are read from a folder.
				{/if}
			</p>

			{#if fileError}
				<ErrorPanel error={fileError} diagnostics={fileDiagnostics} />
			{/if}

			<div class="drop-zone" class:dragging aria-label="Drop export files here">
				<FolderOpen size={26} aria-hidden="true" />
				<p class="drop-title">
					{dragging ? 'Drop to add your export' : 'Drag and drop your export here'}
				</p>
				<p class="drop-hint">Or pick it with the buttons below.</p>
				<div class="picker-actions">
					{#if source === 'lastfm'}
						<button type="button" class="btn-secondary compact" onclick={chooseLastFm}>
							<FileText size={14} aria-hidden="true" /> Choose CSV file
						</button>
					{:else}
						<button
							type="button"
							class="btn-secondary compact"
							onclick={() => chooseSpotify('files')}
						>
							<FileText size={14} aria-hidden="true" /> Choose JSON files
						</button>
						<button
							type="button"
							class="btn-secondary compact"
							onclick={() => chooseSpotify('folder')}
						>
							<FolderOpen size={14} aria-hidden="true" /> Choose folder
						</button>
					{/if}
				</div>
			</div>

			{#if files.length > 0}
				<div class="file-list" aria-live="polite">
					<div class="file-list-head">
						<p class="file-list-title">
							{files.length} file{files.length === 1 ? '' : 's'} selected
						</p>
						<button type="button" class="link-btn file-clear" onclick={clearFiles}>
							<Trash2 size={12} aria-hidden="true" /> Clear
						</button>
					</div>
					<ul>
						{#each files as file (file.name + file.size + file.lastModified)}
							<li class="file-row">
								<FileText size={14} aria-hidden="true" />
								<span class="file-name">{file.name}</span>
								<span class="file-size">{formatBytes(file.size)}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			<div class="step-actions">
				<button
					type="button"
					class="btn-primary compact"
					onclick={goToOptions}
					disabled={files.length === 0}
				>
					Continue <ArrowRight size={13} aria-hidden="true" />
				</button>
			</div>
		</section>
	{:else if step === 'options'}
		<section class="card-section" aria-labelledby="flow-heading">
			<button type="button" class="back-btn inline-flex items-center gap-1" onclick={backToFiles}>
				<ArrowLeft size={13} aria-hidden="true" /> Back
			</button>
			<p class="step-eyebrow">02 · Options</p>
			<h2 id="flow-heading" class="section-title" tabindex="-1" bind:this={headingEl}>
				Import options
			</h2>
			<p class="section-sub">
				{source === 'lastfm' ? 'Last.fm' : 'Spotify'} export with {files.length} file{files.length ===
				1
					? ''
					: 's'}:
				{files.map((file) => file.name).join(', ')}. Records already in Teal are skipped
				automatically.
			</p>

			{#if savedState && !savedState.completed}
				<div class="resume-banner" role="status">
					{#if savedMatches}
						<div>
							<p class="resume-title">Previous import in progress</p>
							<p class="resume-detail">
								You had processed <strong>{savedState.recordsProcessed.toLocaleString()}</strong>
								of <strong>{savedState.totalRecords.toLocaleString()}</strong> records ({formatPercent(
									savedState.recordsProcessed,
									savedState.totalRecords
								)}). Start the import to pick up where you left off. Records already written to Teal
								are skipped from your account, so nothing is duplicated.
							</p>
						</div>
						<button type="button" class="btn-secondary compact" onclick={dismissSavedState}
							>Start fresh instead</button
						>
					{:else}
						<div>
							<p class="resume-title">Unfinished import found</p>
							<p class="resume-detail">
								You processed {savedState.recordsProcessed.toLocaleString()} of
								{savedState.totalRecords.toLocaleString()} records in an earlier import. To resume, pick
								the same export files and options. Records already in Teal are always skipped.
							</p>
						</div>
						<button type="button" class="btn-secondary compact" onclick={dismissSavedState}
							>Clear saved progress</button
						>
					{/if}
				</div>
			{/if}

			<div class="options-list">
				<label class="check-row">
					<input type="checkbox" bind:checked={dryRun} />
					<span class="check-copy">
						<span class="check-name">Dry run</span>
						<span class="check-desc"
							>Preview what would be imported without writing anything to Teal.</span
						>
					</span>
				</label>
				<label class="check-row">
					<input type="checkbox" bind:checked={reverseOrder} />
					<span class="check-copy">
						<span class="check-name">Reverse order</span>
						<span class="check-desc">Process newest records first (default: oldest first).</span>
					</span>
				</label>
				<label class="check-row">
					<input type="checkbox" bind:checked={rocksky} />
					<span class="check-copy">
						<span class="check-name">Cross-post to Rocksky</span>
						<span class="check-desc">
							Also write each play as a Rocksky scrobble, skipping plays Rocksky already has. Leave
							this off if Rocksky's Teal.fm mirror is on, since it already copies new plays.
						</span>
					</span>
				</label>
				<label class="check-row">
					<input type="checkbox" bind:checked={fresh} />
					<span class="check-copy">
						<span class="check-name">Fresh start</span>
						<span class="check-desc">
							Ignore any saved progress and re-check existing records from your account instead of
							using the session cache.
						</span>
					</span>
				</label>
			</div>

			<details class="advanced">
				<summary>Advanced</summary>
				<label class="check-row danger-row">
					<input type="checkbox" bind:checked={dangerZone} />
					<span class="check-copy">
						<span class="check-name">Danger Zone: use all observed quota</span>
						<span class="check-desc">
							Disables Malachite's 15% safety buffer. This can rate-limit every user on your PDS.
							Only use this on a PDS you control.
						</span>
					</span>
				</label>
			</details>

			{#if dryRun}
				<div class="inline-note" role="status">
					Dry run is on. No records will be written to Teal.
				</div>
			{/if}
			{#if dangerZone && !dryRun}
				<div class="inline-warning" role="status">
					Warning: the PDS still enforces its limit, but this may exhaust shared quota and affect
					other users.
				</div>
			{/if}

			<div class="step-actions">
				<button type="button" class="btn-primary compact" onclick={startRun}>
					{dryRun ? 'Start dry run' : 'Start import'}
					<ArrowRight size={13} aria-hidden="true" />
				</button>
			</div>
		</section>
	{:else if step === 'run' || step === 'done'}
		{#if step === 'run'}
			<section class="card-section" aria-labelledby="flow-heading">
				<p class="step-eyebrow">03 · Import</p>
				<h2 id="flow-heading" class="section-title" tabindex="-1" bind:this={headingEl}>
					{dryRun ? 'Running dry run' : 'Importing to Teal'}
				</h2>
				<p class="section-sub">
					Keep this window open while publishing. You can stop after the current batch at any time.
				</p>

				{#if waiting}
					<div class="wait-banner" role="status">
						<div class="wait-text">
							<p class="wait-title">
								{waiting.serverConfirmed
									? 'Paused: your server asked us to slow down'
									: 'Paused to stay within your write quota'}
							</p>
							<p class="wait-detail">
								{waiting.reason} Resumes by itself at {waitingResumeTime}. Your progress is safe;
								keep this window open.
							</p>
						</div>
						<span class="wait-countdown" aria-hidden="true">{waitingCountdown}</span>
						<button
							type="button"
							class="btn-secondary compact wait-retry"
							disabled={waitingSeconds === 0 || waiting.retryable === false}
							onclick={() => (retryRequested = true)}
						>
							Try now
						</button>
					</div>
				{/if}

				<RunProgress
					done={progress?.recordsProcessed ?? 0}
					total={progress?.totalRecords ?? 0}
					unit="records"
					detail={progress
						? `batch ${progress.batchIndex} of ${progress.totalBatches}, ${progress.successCount.toLocaleString()} done`
						: dryRun
							? 'preparing preview'
							: 'checking existing records'}
				/>

				<div class="run-controls">
					<button
						type="button"
						class="btn-secondary compact stop-btn"
						onclick={requestStop}
						disabled={stopRequested}
					>
						{stopRequested ? 'Stopping after current batch...' : 'Stop'}
					</button>
					<p class="run-hint">
						{#if stopRequested}
							Finishing the batch in progress, then stopping cleanly. Anything already written is
							skipped if you resume.
						{:else}
							Stop finishes the batch in progress and then stops cleanly.
						{/if}
					</p>
				</div>
			</section>
		{:else}
			<section class="card-section" aria-labelledby="flow-heading">
				<p class="step-eyebrow">03 · Import</p>
				<h2 id="flow-heading" class="section-title" tabindex="-1" bind:this={headingEl}>
					{#if runError}Import stopped by an error{:else if result?.cancelled}Import stopped{:else if dryRun}Dry
						run complete{:else}Import complete{/if}
				</h2>

				{#if runError}
					<ErrorPanel error={runError} diagnostics={runDiagnostics} />
					<div class="step-actions">
						<button type="button" class="btn-secondary compact" onclick={backToOptions}
							>Back to options</button
						>
						<button type="button" class="btn-primary compact" onclick={startRun}>
							<RotateCcw size={13} aria-hidden="true" /> Try again
						</button>
					</div>
				{:else if result}
					<p class="section-sub">
						{#if result.cancelled}
							The import stopped cleanly after the batch in progress finished. Run the same export
							again to pick up where you left off; records already in Teal are skipped.
						{:else if dryRun}
							Nothing was written. Here is what would have been imported.
						{:else}
							Your records were written to Teal.
						{/if}
					</p>

					<dl class="summary-grid">
						<div class="summary-item">
							<dt>
								{dryRun
									? 'Would be written'
									: result.cancelled
										? 'Written before stopping'
										: 'Written'}
							</dt>
							<dd>{result.successCount.toLocaleString()}</dd>
						</div>
						<div class="summary-item">
							<dt>Errors</dt>
							<dd>{result.errorCount.toLocaleString()}</dd>
						</div>
						<div class="summary-item">
							<dt>Queued</dt>
							<dd>{result.queuedRecords.toLocaleString()}</dd>
						</div>
						<div class="summary-item">
							<dt>Already in Teal</dt>
							<dd>{result.skippedExisting.toLocaleString()}</dd>
						</div>
						<div class="summary-item">
							<dt>Duplicates removed</dt>
							<dd>{result.inputDuplicates.toLocaleString()}</dd>
						</div>
						{#if rocksky}
							<div class="summary-item">
								<dt>Rocksky scrobbles</dt>
								<dd>{result.rockskySuccessCount.toLocaleString()}</dd>
							</div>
							{#if result.rockskyErrorCount > 0}
								<div class="summary-item">
									<dt>Rocksky errors</dt>
									<dd>{result.rockskyErrorCount.toLocaleString()}</dd>
								</div>
							{/if}
						{/if}
					</dl>

					{#if !result.cancelled && !dryRun && result.errorCount > 0}
						<div class="inline-warning" role="status">
							Some records failed. Run the import again with the same export to retry them; records
							that were written are skipped.
						</div>
					{/if}
					{#if result.cancelled && savedState}
						<div class="inline-note" role="status">
							Progress saved. Run the same export again to resume from where you left off.
						</div>
					{/if}

					<div class="step-actions">
						<button type="button" class="btn-secondary compact" onclick={backToTools}
							>All tools</button
						>
						<button type="button" class="btn-primary compact" onclick={resetForAnother}>
							Import another export
						</button>
					</div>
				{/if}
			</section>
		{/if}

		<section class="card-section log-card" aria-labelledby="log-heading">
			<div class="log-head">
				<h2 id="log-heading" class="section-title">Log</h2>
				<div class="log-actions">
					<button
						type="button"
						class="btn-secondary compact"
						onclick={copyLog}
						disabled={logs.length === 0}
					>
						<Clipboard size={13} aria-hidden="true" />
						{logCopyState === 'copied' ? 'Copied' : 'Copy log'}
					</button>
					<button
						type="button"
						class="btn-secondary compact"
						onclick={saveLog}
						disabled={logs.length === 0}
					>
						<Save size={13} aria-hidden="true" />
						{logSaveState === 'saved' ? 'Saved' : 'Save log...'}
					</button>
				</div>
			</div>
			<p class="log-status" role="status" aria-live="polite">
				{#if logCopyState === 'copied'}Log copied to the clipboard.{/if}
				{#if logCopyState === 'failed'}Could not copy the log.{/if}
				{#if logSaveState === 'saved'}Log saved.{/if}
			</p>
			{#if logError}
				<ErrorPanel error={logError} diagnostics={logErrorDiagnostics} />
			{/if}
			<RunLog entries={logs} placeholder="Log lines will appear here." height="300px" />
		</section>
	{/if}
</div>

<style>
	.flow {
		max-width: 52rem;
		margin: 0 auto;
		padding: 0.5rem 1.5rem 3rem;
	}
	.flow-top {
		margin-bottom: 1.25rem;
	}
	.flow-top :global(.back-btn) {
		margin-bottom: 0.65rem;
	}
	.flow-brand {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.flow-tagline {
		margin: 0;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.flow-steps {
		margin: 0 auto 1.5rem;
		max-width: 30rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: color-mix(in srgb, var(--surface) 80%, transparent);
		padding: 0.4rem 0.75rem;
	}
	.flow-steps ol {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.flow-steps li {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		color: var(--muted);
		font-size: 0.68rem;
		font-family: 'JetBrains Mono', monospace;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		white-space: nowrap;
	}
	.flow-step-dot {
		width: 24px;
		height: 24px;
		border-radius: 50%;
		border: 1px solid var(--border);
		background: var(--bg);
		color: var(--muted);
		display: grid;
		place-items: center;
		font-size: 0.68rem;
		flex-shrink: 0;
	}
	.flow-steps li.done {
		color: var(--accent);
	}
	.flow-steps li.done .flow-step-dot {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--bg);
	}
	.flow-steps li.active {
		color: var(--text);
	}
	.flow-steps li.active .flow-step-dot {
		border-color: var(--accent);
		color: var(--accent);
		box-shadow: 0 0 0 4px var(--accent-glow);
	}
	.step-eyebrow {
		font-size: 0.68rem;
		font-family: 'JetBrains Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		color: var(--accent);
		margin: 0 0 0.5rem;
	}
	.card-section :global(.section-title) {
		outline: none;
	}
	.card-section :global(.section-title:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 4px;
		border-radius: 4px;
	}
	.step-actions {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1.4rem;
	}
	.step-actions :global(.btn-primary),
	.step-actions :global(.btn-secondary),
	.picker-actions :global(.btn-secondary),
	.log-actions :global(.btn-secondary),
	.run-controls :global(.btn-secondary),
	.wait-retry {
		width: auto;
		margin-top: 0;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.55rem 0.95rem;
		font-size: 0.84rem;
	}
	.back-btn {
		font-size: 0.78rem;
		margin-bottom: 0.85rem;
	}
	.source-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0.75rem;
	}
	.source-card {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 0.7rem;
		padding: 0.95rem;
		border: 1px solid var(--border);
		border-radius: 12px;
		background: color-mix(in srgb, var(--bg) 45%, var(--surface));
		cursor: pointer;
	}
	.source-card:has(input:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.source-card.selected {
		border-color: color-mix(in srgb, var(--accent) 65%, var(--border));
		background: color-mix(in srgb, var(--accent) 8%, var(--surface));
	}
	.source-card input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
	}
	.source-radio {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		border: 1px solid var(--border);
		margin-top: 0.15rem;
		flex-shrink: 0;
		display: grid;
		place-items: center;
	}
	.source-card.selected .source-radio {
		border-color: var(--accent);
	}
	.source-card.selected .source-radio::after {
		content: '';
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
	}
	.source-copy {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.source-name {
		font-weight: 600;
		font-size: 0.92rem;
	}
	.source-desc {
		font-size: 0.8rem;
		line-height: 1.45;
		color: var(--muted);
	}
	.drop-zone {
		border: 1px dashed var(--border);
		border-radius: 14px;
		padding: 1.5rem 1rem;
		text-align: center;
		background: color-mix(in srgb, var(--bg) 40%, var(--surface));
		color: var(--muted);
		transition:
			border-color 0.2s ease,
			background 0.2s ease;
	}
	.drop-zone.dragging {
		border-color: var(--accent);
		background: var(--accent-glow);
		color: var(--text);
	}
	.drop-title {
		margin: 0.5rem 0 0.15rem;
		font-size: 0.92rem;
		color: var(--text);
		font-weight: 500;
	}
	.drop-hint {
		margin: 0 0 0.85rem;
		font-size: 0.8rem;
	}
	.picker-actions {
		display: flex;
		justify-content: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.file-list {
		margin-top: 1rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface-2);
		padding: 0.65rem 0.85rem;
	}
	.file-list-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.35rem;
	}
	.file-list-title {
		margin: 0;
		font-size: 0.78rem;
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
	}
	.file-clear {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.75rem;
	}
	.file-list ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.file-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.8rem;
		color: var(--text);
		min-width: 0;
	}
	.file-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
	}
	.file-size {
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		flex-shrink: 0;
	}
	.options-list {
		display: flex;
		flex-direction: column;
	}
	.resume-banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.85rem 1rem;
		margin-bottom: 1rem;
		border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border));
		border-radius: 10px;
		background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
	}
	.resume-banner :global(.btn-secondary) {
		width: auto;
		margin-top: 0;
		padding: 0.45rem 0.8rem;
		font-size: 0.8rem;
	}
	.resume-title {
		margin: 0 0 0.25rem;
		font-size: 0.88rem;
		font-weight: 600;
	}
	.resume-detail {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.55;
		color: var(--muted);
		max-width: 36rem;
	}
	.resume-detail strong {
		color: var(--text);
		font-weight: 500;
	}
	.advanced {
		margin-top: 0.75rem;
		border-top: 1px solid var(--border-subtle);
		padding-top: 0.6rem;
	}
	.advanced summary {
		cursor: pointer;
		font-size: 0.78rem;
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		letter-spacing: 0.04em;
		width: fit-content;
	}
	.advanced summary:hover {
		color: var(--text);
	}
	.danger-row {
		border-bottom: none;
	}
	.danger-row .check-name {
		color: var(--warn);
	}
	.inline-note,
	.inline-warning {
		margin-top: 0.85rem;
		padding: 0.6rem 0.75rem;
		border-radius: 8px;
		font-size: 0.8rem;
		line-height: 1.5;
	}
	.inline-note {
		border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border));
		background: color-mix(in srgb, var(--accent) 7%, var(--surface));
		color: var(--muted);
	}
	.inline-warning {
		border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--border));
		background: color-mix(in srgb, var(--warn) 7%, var(--surface));
		color: var(--warn);
	}
	.wait-banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1rem;
		padding: 0.875rem 1rem;
		margin-bottom: 0.75rem;
		border: 1px solid var(--warn);
		border-radius: 8px;
		background: var(--surface-2);
	}
	.wait-text {
		flex: 1 1 14rem;
	}
	.wait-title {
		margin: 0;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--warn);
	}
	.wait-detail {
		margin: 0.2rem 0 0;
		font-size: 0.8rem;
		line-height: 1.5;
		color: var(--muted);
	}
	.wait-countdown {
		font-family: 'JetBrains Mono', monospace;
		font-size: 1.35rem;
		font-variant-numeric: tabular-nums;
		color: var(--text);
	}
	.wait-retry:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.run-controls {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}
	.run-hint {
		margin: 0;
		font-size: 0.78rem;
		line-height: 1.5;
		color: var(--muted);
		flex: 1 1 16rem;
	}
	.stop-btn:not(:disabled) {
		border-color: color-mix(in srgb, var(--warn) 50%, var(--border));
		color: var(--warn);
	}
	.summary-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: 0.6rem;
		margin: 1rem 0 0;
	}
	.summary-item {
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface-2);
		padding: 0.65rem 0.75rem;
	}
	.summary-item dt {
		font-size: 0.7rem;
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.summary-item dd {
		margin: 0.2rem 0 0;
		font-size: 1.25rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.log-card {
		margin-top: 1rem;
	}
	.log-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin-bottom: 0.5rem;
	}
	.log-head .section-title {
		margin: 0;
	}
	.log-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}
	.log-status {
		margin: 0 0 0.5rem;
		min-height: 1.1rem;
		font-size: 0.75rem;
		color: var(--muted);
	}
	@media (max-width: 520px) {
		.flow-step-label {
			display: none;
		}
	}
</style>
