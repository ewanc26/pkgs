<script lang="ts">
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { Client } from '@atproto/lex';
	import { com } from '@bsky/sdk/lexicons';
	import { initOAuth, signInWithOAuth } from '#lib/core/oauth.js';
	import {
		runImport,
		fetchUserGalleries,
		fetchOrphanPhotos,
		organizeOrphanPhotos,
		loadBrowserImportState,
		clearBrowserImportState,
		fileMatchesState,
		getBrowserRemainingPosts,
		formatBrowserImportStateSummary,
		type GalleryInfo,
		type OrphanPhoto,
		type BrowserImportState,
		type Target
	} from '@ewanc26/jasper/browser';
	import logo from '#lib/assets/favicon.svg';
	import {
		SupportSection,
		WaitBanner,
		createRetryFlag,
		guardRun,
		type QuotaWait
	} from '@ewanc26/landing-ui';
	import { ZipWriter, BlobWriter, BlobReader } from '@zip.js/zip.js';
	import {
		Upload,
		Loader2,
		ArrowRight,
		ArrowLeft,
		FolderOpen,
		Image,
		AlertTriangle,
		RotateCcw,
		Trash2,
		ExternalLink,
		FileArchive,
		FolderInput
	} from '@lucide/svelte';

	let step = $state(0);
	let prevStep = $state(0);

	let agent = $state<Client | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let profile = $state<{ displayName?: string; description?: string; avatar?: string } | null>(
		null
	);
	let handle = $state('');
	let file = $state<File | null>(null);
	let dryRun = $state(false);
	let batchSize = $state(100);
	let altText = $state('');
	let reverseOrder = $state(false);
	let totalLimit = $state<number | null>(null);
	let target = $state<Target>('grain');

	// Upload mode state
	let uploadMode = $state<'zip' | 'directory'>('zip');
	let creatingZip = $state(false);
	let zipError = $state<string | null>(null);
	let fileCount = $state(0);

	// Gallery state
	let galleries = $state<GalleryInfo[]>([]);

	// Orphan state
	let orphans = $state<OrphanPhoto[]>([]);
	let loadingOrphans = $state(false);
	let showOrphanStep = $state(false);
	let orphanGalleryUri = $state<string | null>(null);
	let orphanProgress = $state<{ current: number; total: number } | null>(null);

	// Import state persistence
	let savedState = $state<BrowserImportState | null>(null);
	let showResumePrompt = $state(false);

	let isRunning = $state(false);
	let logs = $state<{ level: string; message: string }[]>([]);
	let progress = $state<{ current: number; total: number } | null>(null);
	let waiting = $state<QuotaWait | null>(null);
	let stopping = $state(false);
	// Plain variable: polled synchronously by the importer.
	let cancelled = false;
	const retry = createRetryFlag();

	$effect(() => {
		if (isRunning) return guardRun();
	});

	function startRun() {
		isRunning = true;
		cancelled = false;
		stopping = false;
		waiting = null;
		retry.clear();
	}

	function stopRun() {
		cancelled = true;
		stopping = true;
		waiting = null;
	}

	const runHooks = {
		isCancelled: () => cancelled,
		onWait: (wait: QuotaWait) => (waiting = wait),
		onResume: () => (waiting = null),
		retryNow: retry.consume
	};
	let result = $state<{
		success: number;
		errors: number;
		photosImported?: number;
		galleryItemsCreated?: number;
		dailyLimitReached?: boolean;
	} | null>(null);

	let goingForward = $derived(step >= prevStep);

	function goTo(n: number) {
		prevStep = step;
		step = n;
	}

	function handleFileChange(e: Event) {
		const target = e.target as HTMLInputElement;
		if (target.files && target.files[0]) {
			zipError = null;
			file = target.files[0];
		}
	}

	async function handleDirectoryChange(e: Event) {
		const target = e.target as HTMLInputElement;
		if (!target.files || target.files.length === 0) return;

		creatingZip = true;
		zipError = null;
		fileCount = target.files.length;

		try {
			const blobWriter = new BlobWriter('application/zip');
			const zipWriter = new ZipWriter(blobWriter);

			const files = Array.from(target.files);
			// Sort for consistent ordering
			files.sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath));

			for (const f of files) {
				await zipWriter.add(f.webkitRelativePath, new BlobReader(f));
			}

			const zipBlob = await zipWriter.close();
			file = new File([zipBlob], 'instagram-export.zip', { type: 'application/zip' });
		} catch (err) {
			zipError = `Failed to create ZIP from directory: ${(err as Error).message}`;
			file = null;
		} finally {
			creatingZip = false;
		}
	}

	async function signIn() {
		if (!handle.trim()) return;
		error = null;
		try {
			await signInWithOAuth(handle);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	async function loadGalleries() {
		if (!agent) return;
		try {
			galleries = await fetchUserGalleries(agent);
		} catch (e) {
			console.error('Failed to load galleries:', e);
		}
	}

	async function loadOrphans() {
		if (!agent) return;
		loadingOrphans = true;
		try {
			orphans = await fetchOrphanPhotos(agent);
		} catch (e) {
			console.error('Failed to load orphans:', e);
		} finally {
			loadingOrphans = false;
		}
	}

	async function handleStartImport() {
		if (!agent || !file) return;
		startRun();
		logs = [];
		result = null;
		goTo(3);

		// Check if file matches saved state for resume. Legacy sessions have a
		// single gallery URI; per-post sessions leave it empty.
		const existingState = savedState && fileMatchesState(file, savedState) ? savedState : undefined;
		const resumeGalleryUri = existingState?.galleryUri || null;

		try {
			const importResult = await runImport(
				agent,
				file,
				dryRun,
				resumeGalleryUri,
				batchSize,
				altText || undefined,
				(current, total) => {
					progress = { current, total };
				},
				(level, message) => {
					logs = [...logs, { level, message }];
				},
				existingState,
				(updatedState) => {
					savedState = updatedState;
				},
				target,
				reverseOrder,
				totalLimit ?? undefined,
				runHooks
			);

			result = {
				success: importResult.photosImported || importResult.success,
				errors: importResult.errors,
				photosImported: importResult.photosImported,
				galleryItemsCreated: importResult.galleryItemsCreated,
				dailyLimitReached: importResult.dailyLimitReached
			};

			// Update saved state from result
			if (importResult.state) {
				savedState = importResult.state;
			}

			if (cancelled) {
				logs = [...logs, { level: 'warn', message: 'Import stopped. Progress saved.' }];
			} else if (importResult.dailyLimitReached) {
				logs = [...logs, { level: 'warn', message: 'Daily limit reached. Progress saved.' }];
			} else {
				logs = [
					...logs,
					{ level: 'success', message: dryRun ? 'Dry run complete' : 'Import complete' }
				];
			}
		} catch (error) {
			logs = [...logs, { level: 'error', message: `Import failed: ${error}` }];
			result = { success: 0, errors: 1 };
		} finally {
			isRunning = false;
			progress = null;
		}
	}

	async function handleOrganizeOrphans() {
		if (!agent || !orphanGalleryUri || orphans.length === 0) return;
		startRun();
		logs = [];
		result = null;
		goTo(5);

		try {
			const orgResult = await organizeOrphanPhotos(
				agent,
				orphanGalleryUri,
				orphans.map((o) => o.uri),
				dryRun,
				(current, total) => {
					orphanProgress = { current, total };
				},
				(level, message) => {
					logs = [...logs, { level, message }];
				},
				runHooks
			);

			result = { success: orgResult.success, errors: orgResult.errors };
			logs = [
				...logs,
				cancelled
					? { level: 'warn', message: 'Stopped.' }
					: { level: 'success', message: dryRun ? 'Dry run complete' : 'Orphans organized' }
			];
		} catch (error) {
			logs = [...logs, { level: 'error', message: `Organization failed: ${error}` }];
			result = { success: 0, errors: 1 };
		} finally {
			isRunning = false;
			orphanProgress = null;
		}
	}

	function handleReset() {
		goTo(1);
		file = null;
		dryRun = false;
		logs = [];
		result = null;
		savedState = null;
		zipError = null;
		creatingZip = false;
		uploadMode = 'zip';
	}

	function handleResetOrphans() {
		goTo(0);
		orphans = [];
		orphanGalleryUri = null;
		logs = [];
		result = null;
	}

	function handleClearSavedState() {
		clearBrowserImportState();
		savedState = null;
		showResumePrompt = false;
	}

	function handleResumeImport() {
		if (!savedState) return;
		target = savedState.target || 'grain';
		showResumePrompt = false;
		// User still needs to upload the file
	}

	function handleSignOut() {
		agent = null;
		sessionStorage.clear();
		window.location.reload();
	}

	onMount(async () => {
		try {
			// Check for saved import state
			savedState = loadBrowserImportState();

			agent = await initOAuth();
			if (agent) {
				// Fetch profile record from PDS
				const profileResult = (await agent.call(com.atproto.repo.getRecord.main as any, {
					repo: agent.assertDid,
					collection: 'app.bsky.actor.profile',
					rkey: 'self'
				})) as any;

				const profileRecord = profileResult?.value as
					| {
							displayName?: string;
							description?: string;
							avatar?: {
								ref: { $link: string };
								mimeType: string;
							};
					  }
					| undefined;

				let avatarUrl = undefined;
				const cid = (profileRecord?.avatar as { ref?: { $link?: string } } | undefined)?.ref?.$link;
				if (cid && agent.assertDid) {
					avatarUrl = `https://cdn.bsky.app/img/avatar/plain/${agent.assertDid}/${cid}@jpeg`;
				}

				profile = {
					displayName: profileRecord?.displayName,
					description: profileRecord?.description,
					avatar: avatarUrl
				};

				// A legacy saved state is tied to one gallery, so only offer to
				// resume if that gallery still exists. Per-post sessions have no
				// single gallery to check.
				if (savedState) {
					if ((savedState.target === 'grain' || !savedState.target) && savedState.galleryUri) {
						await loadGalleries();
						const galleryExists = galleries.some((g) => g.uri === savedState?.galleryUri);
						if (galleryExists) {
							showResumePrompt = true;
						} else {
							handleClearSavedState();
						}
					} else {
						showResumePrompt = true;
					}
				}

				goTo(1);
			}
		} catch (e) {
			error = (e as Error).message;
		} finally {
			loading = false;
		}
	});
</script>

<svelte:head>
	<title>Import — Jasper</title>
	<meta
		name="description"
		content="Import Instagram photos to Grain or Spark from your browser. No data leaves your machine except to your own PDS."
	/>
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<header>
		<img src={logo} alt="Jasper" width={48} height={48} class="logo-img" />
		<p class="tagline">
			Import Instagram posts, stories, and videos to Grain or Spark without giving your data to a
			middleman
		</p>
	</header>

	<p class="alert alert-info cli-alert" role="note">
		<strong>Importing a large Instagram archive?</strong> For high-volume imports, we recommend the CLI
		— it's built to handle the throughput. This web interface is best for smaller imports.
	</p>

	<div class="step-viewport">
		{#key step}
			<div
				class="step-slide"
				in:fly={{ x: goingForward ? 40 : -40, duration: 280, easing: cubicOut }}
				out:fly={{ x: goingForward ? -40 : 40, duration: 200, easing: cubicOut }}
			>
				{#if loading}
					<div class="card-section loading-card">
						<Loader2 class="spin" size={24} />
						<p>Loading...</p>
					</div>
				{:else if step === 0}
					<div class="card-section">
						<h2 class="section-title" data-index="01">Sign in</h2>
						<p class="section-sub" style="margin-bottom: 1.5rem;">
							Sign in with your AT Protocol identity to import photos.
						</p>

						{#if error}
							<p class="alert alert-error">{error}</p>
						{/if}

						<div class="field">
							<input
								type="text"
								bind:value={handle}
								placeholder="your.handle"
								onkeydown={(e) => e.key === 'Enter' && signIn()}
							/>
						</div>
						<button class="btn-primary" onclick={signIn}>
							Sign in with OAuth <ArrowRight size={16} />
						</button>
					</div>
				{:else if step === 1}
					<div class="card-section">
						<h2 class="section-title" data-index="02">Choose import type</h2>
						{#if profile}
							<div class="signed-in">
								{#if profile.avatar}
									<img src={profile.avatar} alt="" class="avatar" />
								{/if}
								<span class="signed-in-text">
									{#if profile.displayName}
										Signed in&nbsp;as <strong>{profile.displayName}</strong>
									{:else}
										Signed in
									{/if}
								</span>
							</div>
						{/if}

						{#if showResumePrompt && savedState}
							<div class="resume-prompt">
								<div class="resume-header">
									<RotateCcw size={20} />
									<strong>Resume Previous Import</strong>
								</div>
								<p class="resume-info">
									You have a pending import session from {new Date(
										savedState.createdAt
									).toLocaleDateString()}.
									<br />
									{savedState.importedTimestamps.length} photos imported, {getBrowserRemainingPosts(
										savedState
									)} remaining.
								</p>
								<div class="resume-actions">
									<button class="btn-primary" onclick={handleResumeImport}> Resume Import </button>
									<button
										class="btn-secondary btn-icon"
										onclick={handleClearSavedState}
										title="Clear saved state"
									>
										<Trash2 size={16} />
									</button>
								</div>
							</div>
						{/if}

						{#if savedState}
							<div class="saved-imports-section">
								<h3 class="subsection-title" style="margin-top: 0;">Saved Imports</h3>
								<div class="saved-state-card">
									<div class="saved-state-summary">
										<span class="saved-state-date">
											{new Date(savedState.createdAt).toLocaleDateString()}
										</span>
										<span class="saved-state-progress">
											{savedState.importedTimestamps.length} imported, {getBrowserRemainingPosts(
												savedState
											)} remaining
										</span>
									</div>
									<button
										class="btn-secondary btn-icon saved-state-clear"
										onclick={handleClearSavedState}
										title="Clear saved state"
									>
										<Trash2 size={16} /> Clear
									</button>
								</div>
							</div>
						{/if}

						<div class="choice-cards">
							<button
								class="choice-card"
								onclick={() => {
									goTo(2);
									loadGalleries();
								}}
							>
								<Upload size={24} />
								<span class="choice-title">Import Instagram export</span>
								<span class="choice-desc"
									>Upload a ZIP or extracted folder from your Instagram data export</span
								>
							</button>

							<button
								class="choice-card"
								onclick={() => {
									showOrphanStep = true;
									goTo(4);
									loadOrphans();
								}}
							>
								<FolderOpen size={24} />
								<span class="choice-title">Organize existing photos</span>
								<span class="choice-desc">Add photos from previous imports to a gallery</span>
							</button>
						</div>
						<div class="actions">
							<button class="btn-secondary" onclick={handleSignOut}> Sign out </button>
						</div>
					</div>
				{:else if step === 2}
					<div class="card-section">
						<h2 class="section-title" data-index="03">Upload your export</h2>

						<div class="upload-mode-selector">
							<button
								class="upload-mode-btn"
								class:selected={uploadMode === 'zip'}
								onclick={() => {
									uploadMode = 'zip';
									file = null;
									zipError = null;
								}}
							>
								<FileArchive size={20} />
								<span>Upload ZIP file</span>
							</button>
							<button
								class="upload-mode-btn"
								class:selected={uploadMode === 'directory'}
								onclick={() => {
									uploadMode = 'directory';
									file = null;
									zipError = null;
								}}
							>
								<FolderInput size={20} />
								<span>Upload extracted folder</span>
							</button>
						</div>

						{#if uploadMode === 'zip'}
							<label class="file-drop">
								<input type="file" accept=".zip,application/zip" onchange={handleFileChange} />
								{#if file}
									<span class="file-name">{file.name}</span>
								{:else}
									<span class="file-prompt">
										<Upload size={28} />
										<span>Drop ZIP file or click to browse</span>
									</span>
								{/if}
							</label>
						{:else}
							<label class="file-drop">
								<input type="file" webkitdirectory onchange={handleDirectoryChange} />
								{#if creatingZip}
									<span class="file-prompt">
										<Loader2 class="spin" size={28} />
										<span>Creating ZIP from {fileCount} files...</span>
									</span>
								{:else if file}
									<span class="file-name">{file.name} ({fileCount} files)</span>
								{:else}
									<span class="file-prompt">
										<FolderInput size={28} />
										<span>Select extracted folder or click to browse</span>
									</span>
								{/if}
							</label>
						{/if}

						{#if zipError}
							<p class="alert alert-error">{zipError}</p>
						{/if}

						<h3 class="subsection-title">Target platform</h3>
						<div class="target-selector">
							<button
								class="target-option"
								class:selected={target === 'grain'}
								onclick={() => {
									target = 'grain';
								}}
							>
								<span class="target-name">Grain</span>
								<span class="target-desc">social.grain.photo — single photos + galleries</span>
							</button>
							<button
								class="target-option"
								class:selected={target === 'spark'}
								onclick={() => {
									target = 'spark';
								}}
							>
								<span class="target-name">Spark</span>
								<span class="target-desc"
									>so.sprk.feed.post — posts, stories, and videos (up to 12 images)</span
								>
							</button>
						</div>

						<div class="field">
							<label class="field-label" for="batch-size">Batch size (per-day limit)</label>
							<input id="batch-size" type="number" bind:value={batchSize} min="10" max="500" />
							<span class="field-hint">Prevents hitting blob upload limits. Default: 100</span>
						</div>

						<div class="field">
							<label class="field-label" for="total-limit">Total post limit (optional)</label>
							<input
								id="total-limit"
								type="number"
								bind:value={totalLimit}
								min="1"
								placeholder="No limit"
							/>
							<span class="field-hint">Stop after this many posts. Leave empty for no limit.</span>
						</div>

						<div class="field">
							<label class="field-label" for="alt-text">Alt text override (optional)</label>
							<input
								id="alt-text"
								type="text"
								bind:value={altText}
								placeholder="Use captions as alt text"
							/>
							<span class="field-hint"
								>Set the same alt text for all photos. Leave empty to use captions.</span
							>
						</div>

						<label class="checkbox-line">
							<input type="checkbox" bind:checked={reverseOrder} />
							<span class="field-hint">Reverse order (newest first)</span>
						</label>

						<label class="checkbox-line">
							<input type="checkbox" bind:checked={dryRun} />
							<span class="field-hint">Dry run (preview without importing)</span>
						</label>

						{#if target === 'grain'}
							<p class="section-sub">
								Each Instagram post becomes its own Grain gallery, with the caption as its title and
								description.
							</p>
						{/if}

						<div class="actions">
							<button class="btn-secondary" onclick={() => goTo(1)}>Back</button>
							<button class="btn-primary" disabled={!file} onclick={handleStartImport}>
								{dryRun ? 'Preview' : 'Import'}
								<ArrowRight size={16} />
							</button>
						</div>
					</div>
				{:else if step === 3}
					<div class="card-section">
						<h2 class="section-title" data-index="04">{dryRun ? 'Previewing' : 'Importing'}</h2>

						{#if isRunning}
							<div class="running-indicator">
								<Loader2 class="spin" size={18} />
								<span>Processing...</span>
								{#if progress}
									<div class="progress-bar">
										<div
											class="progress-fill"
											style="width: {Math.round((progress.current / progress.total) * 100)}%"
										></div>
									</div>
									<span class="progress-text">{progress.current} / {progress.total}</span>
								{/if}
							</div>
						{/if}

						{#if isRunning}
							{#if waiting}
								<WaitBanner {waiting} onretry={retry.request} />
							{/if}
							<button class="btn-secondary" disabled={stopping} onclick={stopRun}>
								{stopping ? 'Stopping…' : 'Stop'}
							</button>
						{/if}

						<div class="logs">
							{#each logs as log}
								<p class="log-{log.level}">{log.message}</p>
							{/each}
						</div>

						{#if result}
							<div class="result-summary">
								{#if result.dailyLimitReached}
									<div class="alert alert-warning">
										<AlertTriangle size={16} />
										<div>
											<strong>Daily limit reached</strong>
											<br />
											{result.photosImported || result.success} photo(s) imported this session.
											<br />
											{#if savedState}
												{getBrowserRemainingPosts(savedState)} photos remaining.
												<br />
												Come back tomorrow to continue.
											{/if}
										</div>
									</div>
								{:else}
									<p class="alert alert-info">
										{result.photosImported || result.success} photo(s) {dryRun
											? 'would be '
											: ''}imported.
										{#if result.galleryItemsCreated}
											<br />{result.galleryItemsCreated} gallery items created.
										{/if}
									</p>
								{/if}
							</div>
							<button class="btn-primary" onclick={handleReset}>
								{result.dailyLimitReached ? 'Done for today' : 'Start new import'}
							</button>
						{/if}
					</div>
				{:else if step === 4}
					<div class="card-section">
						<h2 class="section-title" data-index="05">Organize Existing Photos</h2>
						<p class="section-sub">
							Photos imported before the gallery fix need to be linked to a gallery to display on
							Grain.
						</p>

						{#if loadingOrphans}
							<div class="loading-inline">
								<Loader2 class="spin" size={18} /> Scanning for orphan photos...
							</div>
						{:else if orphans.length > 0}
							<div class="alert alert-warning">
								<AlertTriangle size={16} />
								Found <strong>{orphans.length}</strong> photos not linked to any gallery.
							</div>

							<h3 class="subsection-title">Select gallery to add them to</h3>

							{#if galleries.length > 0}
								<div class="gallery-list">
									{#each galleries as gallery}
										<button
											class="gallery-item"
											class:selected={orphanGalleryUri === gallery.uri}
											onclick={() => (orphanGalleryUri = gallery.uri)}
										>
											<Image size={16} />
											<span class="gallery-title">{gallery.title}</span>
										</button>
									{/each}
								</div>
							{/if}

							<label class="checkbox-line">
								<input type="checkbox" bind:checked={dryRun} />
								<span class="field-hint">Dry run (preview changes)</span>
							</label>

							<div class="actions">
								<button class="btn-secondary" onclick={handleResetOrphans}>Back</button>
								<button
									class="btn-primary"
									disabled={!orphanGalleryUri}
									onclick={handleOrganizeOrphans}
								>
									{dryRun ? 'Preview' : 'Add to gallery'}
									<ArrowRight size={16} />
								</button>
							</div>
						{:else}
							<div class="alert alert-success">
								All your photos are already organized into galleries.
							</div>
							<div class="actions">
								<button class="btn-secondary" onclick={handleResetOrphans}>Back</button>
							</div>
						{/if}
					</div>
				{:else if step === 5}
					<div class="card-section">
						<h2 class="section-title" data-index="06">{dryRun ? 'Previewing' : 'Organizing'}</h2>

						{#if isRunning}
							<div class="running-indicator">
								<Loader2 class="spin" size={18} />
								<span>Linking photos to gallery...</span>
								{#if orphanProgress}
									<div class="progress-bar">
										<div
											class="progress-fill"
											style="width: {Math.round(
												(orphanProgress.current / orphanProgress.total) * 100
											)}%"
										></div>
									</div>
									<span class="progress-text"
										>{orphanProgress.current} / {orphanProgress.total}</span
									>
								{/if}
							</div>
						{/if}

						{#if isRunning}
							{#if waiting}
								<WaitBanner {waiting} onretry={retry.request} />
							{/if}
							<button class="btn-secondary" disabled={stopping} onclick={stopRun}>
								{stopping ? 'Stopping…' : 'Stop'}
							</button>
						{/if}

						<div class="logs">
							{#each logs as log}
								<p class="log-{log.level}">{log.message}</p>
							{/each}
						</div>

						{#if result}
							<div class="result-summary">
								<p class="alert alert-info">
									{result.success} photo(s) {dryRun ? 'would be ' : ''}linked to gallery.
								</p>
							</div>
							<button class="btn-primary" onclick={handleResetOrphans}> Done </button>
						{/if}
					</div>
				{/if}
			</div>
		{/key}
	</div>
	<div class="support-cta">
		<SupportSection
			name="Jasper"
			githubUrl="https://github.com/ewanc26/pkgs/tree/main/packages/jasper"
		/>
	</div>

	<footer>
		<a href="/" class="inline-flex items-center gap-1"><ArrowLeft size={14} /> Home</a>
		<span class="sep">·</span>
		<a href="/about">About &amp; privacy</a>
		<span class="sep">·</span>
		<a
			href="https://github.com/ewanc26/pkgs/tree/main/packages/jasper"
			target="_blank"
			rel="noopener"
			class="inline-flex items-center gap-1"><ExternalLink size={14} /> GitHub</a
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
		margin-bottom: 2rem;
		text-align: center;
	}

	.logo-img {
		display: block;
		margin: 0 auto 0.75rem;
		border-radius: 14px;
	}

	.tagline {
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		line-height: 1.6;
		margin: 0;
	}

	.section-sub {
		color: var(--muted);
		font-size: 0.875rem;
		line-height: 1.5;
		margin: 0 0 1.5rem 0;
	}

	.signed-in {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-top: 0.5rem;
		margin-bottom: 1.5rem;
		padding: 0.5rem 0.75rem;
		width: fit-content;
		max-width: 100%;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 7%, transparent);
	}

	.signed-in-text {
		white-space: nowrap;
		font-size: 0.875rem;
	}

	.avatar {
		width: 24px;
		height: 24px;
		border-radius: 50%;
		object-fit: cover;
	}

	.step-viewport {
		display: grid;
		overflow: hidden;
	}
	.step-slide {
		grid-area: 1 / 1;
		min-width: 0;
	}

	.card-section {
		/* Scoped to this page: the shared card uses 12px and a flat surface. */
		background: linear-gradient(
			180deg,
			color-mix(in srgb, var(--accent) 5%, var(--surface)) 0%,
			var(--surface) 60%
		);
		border: 1px solid var(--border);
		border-radius: 14px;
		padding: 2rem;
		box-shadow:
			0 1px 0 0 rgba(255, 255, 255, 0.04) inset,
			0 20px 40px -24px rgba(0, 0, 0, 0.55);
	}

	/* Numbered section header: mono index, title, and a fading hairline. */
	.section-title {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
		font-size: 1.2rem;
		font-weight: 500;
		letter-spacing: -0.02em;
		color: var(--text);
		margin: 0 0 0.5rem;
	}
	.section-title::before {
		content: attr(data-index);
		flex-shrink: 0;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		font-weight: 500;
		letter-spacing: 0.1em;
		color: var(--accent);
	}
	.section-title::after {
		content: '';
		flex: 1;
		min-width: 1.5rem;
		height: 1px;
		background: linear-gradient(to right, var(--border), transparent);
		transform: translateY(-0.25rem);
	}

	.loading-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1rem;
		text-align: center;
	}

	.spin {
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	.choice-cards {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.resume-prompt {
		background: linear-gradient(180deg, rgba(251, 146, 60, 0.12) 0%, rgba(251, 146, 60, 0.04) 100%);
		border: 1px solid rgba(251, 146, 60, 0.3);
		border-radius: 14px;
		padding: 1rem 1.1rem;
		margin-bottom: 1.5rem;
	}

	.resume-header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: #fb923c;
		margin-bottom: 0.5rem;
	}

	.resume-info {
		font-size: 0.85rem;
		color: var(--muted);
		margin: 0 0 1rem 0;
		line-height: 1.5;
	}

	.resume-actions {
		display: flex;
		gap: 0.5rem;
	}

	.btn-icon {
		padding: 0.5rem;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.saved-imports-section {
		margin-bottom: 1.5rem;
	}

	.saved-state-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.85rem 1rem;
		background: linear-gradient(
			180deg,
			color-mix(in srgb, var(--accent) 5%, var(--surface-2)) 0%,
			var(--surface-2) 100%
		);
		border: 1px solid var(--border);
		border-radius: 14px;
	}

	.saved-state-summary {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.saved-state-date {
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--text);
	}

	.saved-state-progress {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.75rem;
		color: var(--muted);
	}

	.saved-state-clear {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.8rem;
		padding: 0.4rem 0.65rem;
	}

	/* Choice cards: the icon is the accent-tinted tile (svg element itself). */
	.choice-card {
		display: grid;
		grid-template-columns: auto 1fr;
		column-gap: 1rem;
		row-gap: 0.2rem;
		align-items: center;
		padding: 1.1rem 1.2rem;
		background: linear-gradient(
			180deg,
			color-mix(in srgb, var(--accent) 5%, var(--surface-2)) 0%,
			var(--surface-2) 100%
		);
		border: 1px solid var(--border);
		border-radius: 14px;
		text-align: left;
		cursor: pointer;
		color: var(--text);
		transition:
			border-color 0.15s,
			background 0.15s;
	}

	.choice-card > :global(svg),
	.upload-mode-btn > :global(svg),
	.gallery-item > :global(svg) {
		flex-shrink: 0;
		box-sizing: content-box;
		padding: 0.6rem;
		border-radius: 10px;
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, transparent);
		border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
	}

	.choice-card > :global(svg) {
		grid-row: 1 / span 2;
	}

	.choice-card:hover {
		border-color: var(--accent);
		background: var(--bg-hover);
	}

	.choice-title {
		font-weight: 600;
		color: var(--text);
	}

	.choice-desc {
		font-size: 0.85rem;
		color: var(--muted);
		line-height: 1.45;
	}

	.file-drop {
		display: block;
		padding: 2.5rem;
		border: 1px dashed var(--border);
		border-radius: 14px;
		background: color-mix(in srgb, var(--accent) 3%, var(--bg));
		text-align: center;
		cursor: pointer;
		margin-bottom: 1rem;
		transition:
			border-color 0.15s,
			background 0.15s;
	}

	.file-drop:hover {
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 7%, var(--bg));
	}

	.file-drop:focus-within {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px var(--accent-glow);
	}

	.file-drop input {
		display: none;
	}

	.file-prompt {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.75rem;
		color: var(--muted);
	}

	.file-name {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.85rem;
		color: var(--text);
		overflow-wrap: anywhere;
	}

	.field {
		margin-top: 1.5rem;
		margin-bottom: 1.5rem;
	}

	.field-label {
		display: block;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		font-weight: 500;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--accent);
		margin-bottom: 0.4rem;
	}

	.field input[type='text'],
	.field input[type='number'] {
		width: 100%;
		padding: 0.6rem 0.75rem;
		border-radius: 10px;
		border: 1px solid var(--border);
		background: var(--bg);
		color: var(--text);
		font-size: 1rem;
		transition:
			border-color 0.15s,
			box-shadow 0.15s;
	}

	.field input[type='text']:focus,
	.field input[type='number']:focus {
		outline: none;
		border-color: var(--accent);
		box-shadow: 0 0 0 3px var(--accent-glow);
	}

	.field input[type='number'] {
		max-width: 120px;
	}

	.field-hint {
		display: block;
		font-size: 0.8rem;
		line-height: 1.45;
		color: var(--muted);
		margin-top: 0.3rem;
	}

	.upload-mode-selector {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.upload-mode-btn {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.6rem;
		padding: 0.7rem 1rem;
		background: linear-gradient(
			180deg,
			color-mix(in srgb, var(--accent) 5%, var(--surface-2)) 0%,
			var(--surface-2) 100%
		);
		border: 1px solid var(--border);
		border-radius: 14px;
		cursor: pointer;
		font-size: 0.9rem;
		color: var(--text);
		transition:
			border-color 0.15s,
			background 0.15s;
	}

	.upload-mode-btn:hover {
		border-color: var(--accent);
		background: var(--bg-hover);
	}

	.upload-mode-btn.selected {
		border-color: var(--accent);
		background: var(--bg-hover);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.checkbox-line {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin: 1rem 0;
		cursor: pointer;
	}

	.checkbox-line input[type='checkbox'] {
		accent-color: var(--accent);
		width: 1rem;
		height: 1rem;
		margin: 0;
	}

	/* Mono uppercase eyebrow for sub-groups inside a step. */
	.subsection-title {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		font-weight: 500;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--accent);
		margin: 1.75rem 0 0.6rem;
	}

	.target-selector {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.target-option {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.8rem 1rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 14px;
		cursor: pointer;
		text-align: left;
		transition:
			border-color 0.15s,
			background 0.15s;
	}

	.target-option:hover {
		border-color: var(--accent);
		background: var(--bg-hover);
	}

	.target-option.selected {
		border-color: var(--accent);
		background: var(--bg-hover);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.target-name {
		font-weight: 600;
		color: var(--text);
	}

	.target-desc {
		font-size: 0.8rem;
		line-height: 1.4;
		color: var(--muted);
	}

	.gallery-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.gallery-item {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.65rem 0.9rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 14px;
		color: var(--text);
		cursor: pointer;
		transition:
			border-color 0.15s,
			background 0.15s;
	}

	.gallery-item:hover {
		border-color: var(--accent);
	}

	.gallery-item.selected {
		border-color: var(--accent);
		background: var(--bg-hover);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.gallery-title {
		flex: 1;
		text-align: left;
	}

	.gallery-date {
		font-size: 0.8rem;
		color: var(--muted);
	}

	.loading-inline {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--muted);
		padding: 1rem 0;
	}

	.actions {
		display: flex;
		gap: 0.75rem;
		margin-top: 1rem;
	}

	.actions button {
		flex: 1;
	}

	.running-indicator {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.6rem;
		padding: 1.25rem 1rem;
		color: var(--accent);
		margin-bottom: 1rem;
		border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
		border-radius: 14px;
		background: color-mix(in srgb, var(--accent) 6%, transparent);
	}

	.progress-bar {
		width: 100%;
		height: 6px;
		background: var(--border);
		border-radius: 999px;
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		background: var(--accent);
		border-radius: 999px;
		transition: width 0.3s ease;
	}

	.progress-text {
		font-size: 0.75rem;
		font-family: 'JetBrains Mono', monospace;
		color: var(--text);
	}

	.logs {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.78rem;
		line-height: 1.6;
		margin-bottom: 1rem;
		padding: 0.6rem 0.9rem;
		max-height: 18rem;
		overflow-y: auto;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 14px;
		overflow-wrap: anywhere;
	}

	.logs:empty {
		display: none;
	}

	.logs p {
		margin: 0;
		padding: 0.2rem 0;
	}

	.log-info {
		color: var(--muted);
	}
	.log-success {
		color: var(--accent);
	}
	.log-error {
		color: var(--error);
	}
	.log-warn {
		color: var(--warn);
	}

	.result-summary {
		margin: 1.5rem 0;
	}

	.alert {
		padding: 0.8rem 1rem;
		border-radius: 14px;
		font-size: 0.9rem;
		line-height: 1.5;
	}

	.alert-info {
		background: var(--surface-2);
		border: 1px solid var(--border);
	}
	.cli-alert {
		margin-bottom: 1.5rem;
	}

	.alert-warning {
		background: rgba(245, 158, 11, 0.1);
		border: 1px solid rgba(245, 158, 11, 0.3);
		color: #fbbf24;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.alert-success {
		background: rgba(16, 185, 129, 0.1);
		border: 1px solid rgba(16, 185, 129, 0.3);
		color: #10b981;
	}

	.alert-error {
		background: rgba(239, 68, 68, 0.1);
		border: 1px solid rgba(239, 68, 68, 0.3);
		color: #ef4444;
	}

	/* Keyboard focus: a clear accent ring on every control in the flow. */
	:where(button, a, input, label):focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.field input:focus-visible,
	.checkbox-line input:focus-visible {
		outline-offset: 0;
	}

	footer {
		text-align: center;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.72rem;
		letter-spacing: 0.04em;
		color: var(--muted);
		margin-top: 2rem;
	}

	.support-cta {
		margin-top: 4rem;
	}

	/* At phone width the three support links stack. Give them one shared
	   width (the full card width) so "Buy me a coffee" doesn't look wider
	   than the two ghost buttons. Scoped here so other apps keep their layout. */
	@media (max-width: 480px) {
		.support-cta :global(.support-actions) {
			flex-direction: column;
			align-items: stretch;
		}

		.support-cta :global(.support-actions > a) {
			width: 100%;
			box-sizing: border-box;
			justify-content: center;
		}
	}

	footer a {
		color: var(--muted);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	footer a:hover {
		color: var(--accent);
	}
	.sep {
		margin: 0 0.4rem;
	}

	@media (max-width: 480px) {
		main {
			padding: 2rem 1rem 4rem;
		}

		.card-section {
			padding: 1.25rem;
		}

		.signed-in-text {
			white-space: normal;
		}

		.resume-actions {
			flex-wrap: wrap;
		}

		.resume-actions .btn-primary {
			flex: 1;
		}

		.saved-state-card {
			flex-wrap: wrap;
		}

		.upload-mode-selector {
			flex-direction: column;
		}

		.file-drop {
			padding: 1.75rem 1rem;
		}

		.choice-card {
			padding: 1rem;
		}
	}
</style>
