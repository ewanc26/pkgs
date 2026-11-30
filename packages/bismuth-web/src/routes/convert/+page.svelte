<script lang="ts">
	import {
		documentToMarkdown,
		contentToMarkdown,
		pcktContentToMarkdown,
		offprintContentToMarkdown,
		resolvePdsEndpoint,
		listDocuments,
	} from "#lib/convert.js";
	import {
		ArrowLeft,
		Check,
		Copy,
		Download,
		Upload,
		RefreshCw,
		Globe,
		LogIn,
		LogOut,
	} from "@lucide/svelte";
	import { SupportSection } from "@ewanc26/landing-ui";
	import type { StandardDocument } from "@ewanc26/bismuth";
	import { onMount } from "svelte";
	import { initOAuth, signInWithOAuth } from "#lib/core/oauth.js";
	import type { Agent } from "@atproto/api";

	type Mode = "convert" | "fetch";
	let mode = $state<Mode>("convert");

	// ── OAuth state ───────────────────────────────────────────────────────────
	const HANDLE_KEY = "bismuth:signed-in-handle";

	let agent = $state<Agent | null>(null);
	let authHandle = $state("");
	let authLoading = $state(true);
	let authError = $state("");
	/**
	 * The OAuth Agent only exposes a DID, so the handle typed at sign-in is
	 * stashed across the authorisation redirect purely for display.
	 */
	let signedInHandle = $state("");
	let signedInAs = $derived(signedInHandle || agent?.did || "signed in");

	onMount(async () => {
		try {
			agent = await initOAuth();
			if (agent) {
				signedInHandle = sessionStorage.getItem(HANDLE_KEY) ?? "";
			}
		} catch (e: any) {
			console.warn("[bismuth] OAuth init failed:", e);
		} finally {
			authLoading = false;
		}
	});

	async function doLogin() {
		if (!authHandle.trim()) return;
		authError = "";
		try {
			try {
				sessionStorage.setItem(HANDLE_KEY, authHandle.trim());
			} catch {
				// sessionStorage unavailable — the DID is shown instead.
			}
			await signInWithOAuth(authHandle.trim());
		} catch (e: any) {
			authError = e.message || "Sign-in failed";
		}
	}

	async function doLogout() {
		// BrowserOAuthClient handles session removal on init if no session is found,
		// but to manually log out we just need to clear the session from the client.
		// For now, simple reload works as we don't store the session across reloads 
		// unless BrowserOAuthClient.init() finds it.
		// Actually, we should probably have a proper logout in the oauth helper.
		// But clearing localStorage/sessionStorage works.
		localStorage.clear();
		sessionStorage.clear();
		window.location.reload();
	}

	async function logToolkitUse(count: number) {
		if (!agent) return;
		try {
			await agent.com.atproto.repo.createRecord({
				repo: agent.assertDid,
				collection: 'click.croft.toolkit.use',
				record: {
					$type: 'click.croft.toolkit.use',
					tool: {
						$type: 'click.croft.tools.bismuth',
						documentsConverted: count
					},
					createdAt: new Date().toISOString()
				}
			});
		} catch (e) {
			console.warn("[bismuth] Failed to log toolkit usage:", e);
		}
	}

	// ── Convert state ─────────────────────────────────────────────────────────
	let inputJson = $state("");
	let output = $state("");
	let convertError = $state("");
	let detectedType = $state("");
	let frontmatter = $state(false);
	let sourceDid = $state("");
	let pageBreak = $state("");
	let isDragging = $state(false);
	let converting = $state(false);
	let copied = $state(false);

	function detectType(data: Record<string, unknown>): string {
		const type = data["$type"] as string | undefined;

		if (type === "site.standard.document") return "document";
		if (type === "pub.leaflet.content") return "leaflet";
		if (type === "blog.pckt.content") return "pckt";
		if (type === "app.offprint.content") return "offprint";

		return "";
	}

	async function convert() {
		convertError = "";
		output = "";
		detectedType = "";

		if (!inputJson.trim()) {
			convertError = "Paste or upload a JSON document first.";
			return;
		}

		let data: Record<string, unknown>;

		try {
			data = JSON.parse(inputJson);
		} catch {
			convertError = "Invalid JSON — check your input and try again.";
			return;
		}

		const type = detectType(data);

		if (!type) {
			convertError =
				"Unrecognised content type. Expected $type to be one of: site.standard.document, pub.leaflet.content, blog.pckt.content, app.offprint.content.";
			return;
		}

		detectedType = type;
		converting = true;

		try {
			const opts = {
				frontmatter,
				pageBreak: pageBreak.trim() || undefined,
			};

			let md = "";

			switch (type) {
				case "document":
					md = documentToMarkdown(data as any, opts);
					break;

				case "leaflet":
					md = contentToMarkdown(data as any, opts);
					break;

				case "pckt":
					md = await pcktContentToMarkdown(
						data as any,
						sourceDid.trim() || undefined,
						opts,
					);
					break;

				case "offprint":
					md = offprintContentToMarkdown(data as any, opts);
					break;
			}

			output = md;
			
			// Log use if signed in
			if (agent) {
				await logToolkitUse(1);
			}
		} catch (e: unknown) {
			convertError =
				e instanceof Error ? e.message : "Conversion failed.";
		} finally {
			converting = false;
		}
	}

	async function copyToClipboard() {
		try {
			await navigator.clipboard.writeText(output);
			copied = true;

			setTimeout(() => {
				copied = false;
			}, 1500);
		} catch {
			const ta = document.createElement("textarea");

			ta.value = output;
			document.body.appendChild(ta);
			ta.select();

			document.execCommand("copy");

			document.body.removeChild(ta);
		}
	}

	function triggerDownload(content: string, filename: string) {
		const blob = new Blob([content], {
			type: "text/markdown",
		});

		const url = URL.createObjectURL(blob);

		const a = document.createElement("a");

		a.href = url;
		a.download = filename;
		a.click();

		URL.revokeObjectURL(url);
	}

	function downloadMd() {
		triggerDownload(output, "document.md");
	}

	function handleFileUpload(file: File) {
		const reader = new FileReader();

		reader.onload = () => {
			inputJson = reader.result as string;
			convert();
		};

		reader.readAsText(file);
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();

		isDragging = false;

		const file = e.dataTransfer?.files[0];

		if (file && file.type === "application/json") {
			handleFileUpload(file);
		}
	}

	function handleFileInput(e: Event) {
		const target = e.target as HTMLInputElement;
		const file = target.files?.[0];

		if (file) {
			handleFileUpload(file);
		}
	}

	// ── Fetch state ───────────────────────────────────────────────────────────
	interface FetchDocResult {
		rkey: string;
		title: string;
		markdown: string;
	}

	let fetchDid = $state("");
	let fetchRkey = $state("");
	let fetchPdsOverride = $state("");
	let fetchFrontmatter = $state(true);
	let fetchLoading = $state(false);
	let fetchError = $state("");
	let fetchResults = $state<FetchDocResult[]>([]);

	async function fetchDocs() {
		fetchError = "";
		fetchResults = [];

		if (!fetchDid.trim()) {
			fetchError = "--did is required.";
			return;
		}

		if (!fetchRkey.trim()) {
			fetchError = "--rkey is required.";
			return;
		}

		fetchLoading = true;

		try {
			const pds =
				fetchPdsOverride.trim() ||
				(await resolvePdsEndpoint(fetchDid.trim()));

			const docs = await listDocuments(
				pds,
				fetchDid.trim(),
				fetchRkey.trim(),
			);

			if (docs.length === 0) {
				fetchError = "No documents found for this publication.";
				return;
			}

			fetchResults = docs.map(({ rkey, doc }) => ({
				rkey,
				title: (doc as StandardDocument).title ?? rkey,
				markdown: documentToMarkdown(doc as StandardDocument, {
					frontmatter: fetchFrontmatter,
				}),
			}));

			// Log use if signed in
			if (agent) {
				await logToolkitUse(fetchResults.length);
			}
		} catch (e: unknown) {
			fetchError = e instanceof Error ? e.message : "Fetch failed.";
		} finally {
			fetchLoading = false;
		}
	}

	function downloadFetchResult(result: FetchDocResult) {
		triggerDownload(result.markdown, `${result.rkey}.md`);
	}

	async function downloadAll() {
		for (let i = 0; i < fetchResults.length; i++) {
			if (i > 0) {
				await new Promise((r) => setTimeout(r, 120));
			}

			downloadFetchResult(fetchResults[i]);
		}
	}
</script>

<svelte:head>
	<title>Convert — Bismuth</title>
</svelte:head>

<main>
	<div class="header-row">
		<a href="/" class="back-btn">
			<ArrowLeft size={14} />
			Back
		</a>

		<div class="auth-box">
			{#if authLoading}
				<div class="auth-loading">
					<RefreshCw size={12} class="spin" />
				</div>
			{:else if agent}
				<div class="auth-user">
					<span class="user-handle" title={agent.did}>{signedInAs}</span>
					<button class="btn-ghost-icon" onclick={doLogout} title="Sign out">
						<LogOut size={14} />
					</button>
				</div>
			{:else}
				<div class="auth-login">
					<input
						type="text"
						bind:value={authHandle}
						placeholder="handle.bsky.social"
						class="auth-input"
						onkeydown={(e) => e.key === "Enter" && doLogin()}
					/>
					<button class="btn-auth" onclick={doLogin} title="Sign in to log usage">
						<LogIn size={14} />
					</button>
				</div>
			{/if}
		</div>
	</div>

	{#if authError}
		<div class="alert alert-error auth-alert">
			{authError}
		</div>
	{/if}

	<div class="mode-tabs">
		<button
			type="button"
			class="mode-tab"
			class:active={mode === "convert"}
			onclick={() => (mode = "convert")}
		>
			convert
		</button>

		<button
			type="button"
			class="mode-tab"
			class:active={mode === "fetch"}
			onclick={() => (mode = "fetch")}
		>
			<Globe size={13} />
			fetch
		</button>
	</div>

	{#if mode === "convert"}
		<div class="alert alert-info" role="note" style="margin-bottom: 1rem;">
			<strong>Converting a large batch or a whole publication?</strong> For high-volume work, we
			recommend the CLI — it's built to handle the throughput. This web interface is best for
			individual documents and smaller jobs.
		</div>
	{/if}

	{#if mode === "convert"}
		<div class="card-section">
			<h2 class="section-title">Convert document</h2>

			<p class="section-sub">
				Paste JSON or upload a file. Bismuth detects the content type
				automatically.
			</p>

			<div class="form">
				<fieldset class="field">
					<legend class="field-label"> JSON input </legend>

					<div
						class="drop-zone"
						role="group"
						aria-describedby="json-input-help"
						class:dragging={isDragging}
						ondragover={(e) => {
							e.preventDefault();
							isDragging = true;
						}}
						ondragleave={() => {
							isDragging = false;
						}}
						ondrop={handleDrop}
					>
						<textarea
							id="json-input"
							bind:value={inputJson}
							placeholder="Paste your ATProto document JSON here, or drag & drop a .json file..."
							spellcheck="false"
						></textarea>

						<div
							class="drop-overlay"
							class:visible={isDragging}
							aria-hidden="true"
						>
							<Upload size={24} />
							<span>Drop .json file</span>
						</div>
					</div>

					<p id="json-input-help" class="field-hint">
						Paste JSON here, drag in a .json file, or upload one
						below.
					</p>

					<div class="upload-row">
						<label class="upload-btn">
							<Upload size={14} />
							Upload file

							<input
								type="file"
								accept=".json,application/json"
								onchange={handleFileInput}
								hidden
							/>
						</label>
					</div>
				</fieldset>

				<div class="toggle-row">
					<input
						type="checkbox"
						id="frontmatter"
						bind:checked={frontmatter}
					/>

					<label for="frontmatter"> Include YAML front matter </label>
				</div>

				{#if detectedType === "pckt" || sourceDid}
					<div class="field">
						<label class="field-label" for="source-did">
							Source DID
						</label>

						<input
							id="source-did"
							class="text-input"
							type="text"
							bind:value={sourceDid}
							placeholder="did:plc:… — required for extended-mode Pckt blobs"
						/>
					</div>
				{:else}
					<button
						type="button"
						class="ghost-hint"
						onclick={() => (sourceDid = " ")}
						title="Required for blog.pckt.content documents that store content in blobs rather than inline"
					>
						+ source DID (Pckt blob mode)
					</button>
				{/if}

				<details class="advanced">
					<summary>Advanced</summary>

					<div class="field" style="margin-top: 0.75rem;">
						<label class="field-label" for="page-break">
							Page break separator
						</label>

						<input
							id="page-break"
							class="text-input"
							type="text"
							bind:value={pageBreak}
							placeholder={String.raw`\n\n---\n\n`}
						/>

						<span class="field-hint">
							Inserted between pages in multi-page Leaflet
							documents.
						</span>
					</div>
				</details>

				<button
					type="button"
					class="btn-primary"
					onclick={convert}
					disabled={converting}
				>
					{#if converting}
						<RefreshCw size={14} class="spin" />
						Converting…
					{:else}
						Convert to Markdown
					{/if}
				</button>
			</div>

			{#if convertError}
				<div class="alert alert-error" style="margin-top: 1rem;">
					{convertError}
				</div>
			{/if}

			{#if output}
				<div class="output-section">
					<div class="output-header">
						{#if detectedType}
							<span class="type-badge">
								{detectedType}
							</span>
						{/if}

						<div class="output-actions">
							<button
								type="button"
								class="btn-icon copy-btn"
								onclick={copyToClipboard}
								title="Copy to clipboard"
							>
								{#if copied}
									<Check size={15} />
									<span class="copied-tip" role="status">Copied</span>
								{:else}
									<Copy size={15} />
								{/if}
							</button>

							<button
								type="button"
								class="btn-icon"
								onclick={downloadMd}
								title="Download .md"
							>
								<Download size={15} />
							</button>
						</div>
					</div>

					<div class="output-area">
						{output}
					</div>
				</div>
			{/if}
		</div>
	{:else if mode === "fetch"}
		<div class="card-section">
			<h2 class="section-title">Fetch publication</h2>

			<p class="section-sub">
				Fetch all documents from a publication and convert them to Markdown.
			</p>

			<div class="form">
				<div class="field">
					<label class="field-label" for="fetch-did">Source DID</label>
					<input
						id="fetch-did"
						class="text-input"
						type="text"
						bind:value={fetchDid}
						placeholder="did:plc:…"
					/>
				</div>

				<div class="field">
					<label class="field-label" for="fetch-rkey">Publication Rkey</label>
					<input
						id="fetch-rkey"
						class="text-input"
						type="text"
						bind:value={fetchRkey}
						placeholder="rkey"
					/>
				</div>

				<div class="toggle-row">
					<input
						type="checkbox"
						id="fetch-frontmatter"
						bind:checked={fetchFrontmatter}
					/>
					<label for="fetch-frontmatter"> Include YAML front matter </label>
				</div>

				<div class="field">
					<label class="field-label" for="fetch-pds">PDS Endpoint (optional)</label>
					<input
						id="fetch-pds"
						class="text-input"
						type="text"
						bind:value={fetchPdsOverride}
						placeholder="https://bsky.social"
					/>
				</div>

				<button
					type="button"
					class="btn-primary"
					onclick={fetchDocs}
					disabled={fetchLoading}
				>
					{#if fetchLoading}
						<RefreshCw size={14} class="spin" />
						Fetching…
					{:else}
						Fetch documents
					{/if}
				</button>
			</div>

			{#if fetchError}
				<div class="alert alert-error" style="margin-top: 1rem;">
					{fetchError}
				</div>
			{/if}

			{#if fetchResults.length > 0}
				<div class="output-section">
					<div class="output-header">
						<span>Fetched {fetchResults.length} documents</span>
						<button class="btn-primary" onclick={downloadAll}>Download all</button>
					</div>

					<div class="results-list" style="margin-top: 1rem;">
						{#each fetchResults as result}
							<div class="result-item">
								<span class="result-label">{result.rkey} — {result.title}</span>
								<button class="btn-icon" onclick={() => downloadFetchResult(result)}>
									<Download size={15} />
								</button>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}
	<div class="support-cta">
		<SupportSection name="Bismuth" githubUrl="https://github.com/ewanc26/pkgs/tree/main/packages/bismuth" />
	</div>
</main>

<style>
	main {
		max-width: 680px;
		margin: 0 auto;
		padding: 3rem 1.5rem 5rem;
	}

	.support-cta {
		margin-top: 4rem;
	}

	/* ── shared focus ring ─────────────────────────────────────────────────── */
	.back-btn:focus-visible,
	.btn-ghost-icon:focus-visible,
	.btn-auth:focus-visible,
	.mode-tab:focus-visible,
	.btn-icon:focus-visible,
	.btn-primary:focus-visible,
	.ghost-hint:focus-visible,
	.result-item button:focus-visible,
	summary:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.upload-btn:focus-within {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.auth-input:focus-visible {
		outline: none;
	}
	.auth-box:focus-within {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px var(--accent-glow);
	}

	/* ── header ─────────────────────────────────────────────────────────────── */
	.header-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	.header-row .back-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 0;
		padding: 0.4rem 0.8rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface);
		color: var(--muted);
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.header-row .back-btn:hover {
		border-color: var(--accent);
		color: var(--text);
	}

	.auth-box {
		display: flex;
		align-items: center;
		max-width: 100%;
		padding: 0.2rem 0.2rem 0.2rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: linear-gradient(
				180deg,
				color-mix(in srgb, var(--accent) 6%, transparent),
				transparent
			),
			var(--surface);
		transition: border-color 0.15s;
	}
	.auth-loading {
		display: flex;
		align-items: center;
		color: var(--muted);
		padding-right: 0.5rem;
	}
	.auth-user {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.user-handle {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.75rem;
		color: var(--muted);
		max-width: 12rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.btn-ghost-icon {
		background: none;
		border: none;
		border-radius: 999px;
		color: var(--muted);
		cursor: pointer;
		display: flex;
		align-items: center;
		padding: 0.35rem;
		transition: color 0.15s;
	}
	.btn-ghost-icon:hover {
		color: var(--text);
	}
	.auth-login {
		display: flex;
		align-items: center;
		gap: 0.3rem;
	}
	.auth-input {
		background: transparent;
		border: none;
		padding: 0.3rem 0.4rem;
		color: var(--text);
		font-size: 1rem;
		font-family: 'JetBrains Mono', monospace;
		width: 12.5rem;
		max-width: 100%;
	}
	.auth-input::placeholder {
		color: var(--muted);
	}
	.btn-auth {
		background: var(--accent-glow);
		border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
		border-radius: 999px;
		padding: 0.4rem;
		color: var(--accent);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		transition:
			border-color 0.15s,
			color 0.15s;
	}
	.btn-auth:hover {
		border-color: var(--accent);
		color: var(--text);
	}
	.auth-alert {
		margin-bottom: 1rem;
	}

	/* ── mode tabs (segmented control) ─────────────────────────────────────── */
	.mode-tabs {
		display: inline-flex;
		gap: 0.25rem;
		padding: 0.25rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface);
		margin-bottom: 1.5rem;
	}
	.mode-tab {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		background: none;
		border: 1px solid transparent;
		border-radius: 999px;
		color: var(--muted);
		font-size: 0.75rem;
		font-family: 'JetBrains Mono', monospace;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		padding: 0.4rem 0.9rem;
		cursor: pointer;
		transition:
			color 0.15s,
			background 0.15s,
			border-color 0.15s;
	}
	.mode-tab:hover {
		color: var(--text);
	}
	.mode-tab.active {
		color: var(--accent);
		background: var(--accent-glow);
		border-color: color-mix(in srgb, var(--accent) 30%, transparent);
	}

	/* ── panels ─────────────────────────────────────────────────────────────── */
	.card-section {
		background:
			linear-gradient(
					180deg,
					color-mix(in srgb, var(--accent) 6%, transparent),
					transparent 55%
				),
			var(--surface);
		border: 1px solid var(--border);
		border-radius: 14px;
		padding: 2rem;
	}

	/* numbered section header with mono eyebrow */
	.section-title {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		font-size: 1.25rem;
		font-weight: 500;
		letter-spacing: -0.01em;
		margin: 0 0 0.5rem;
		color: var(--text);
	}
	.section-title::before {
		content: '01';
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		font-weight: 400;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--accent);
	}
	.section-sub {
		margin-bottom: 1.5rem;
	}

	/* ── drop zone & paste area ────────────────────────────────────────────── */
	fieldset.field {
		border: none;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.field-label {
		font-size: 0.7rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--muted);
		margin-bottom: 0.25rem;
	}
	.drop-zone {
		position: relative;
	}
	.drop-zone textarea {
		border-radius: 14px;
		background: var(--surface-2);
		min-height: 14rem;
		transition:
			border-color 0.15s,
			box-shadow 0.15s;
	}
	.drop-zone.dragging textarea {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px var(--accent-glow);
	}

	.drop-overlay {
		position: absolute;
		inset: 0;
		background: color-mix(in srgb, var(--surface-2) 96%, transparent);
		border: 2px dashed var(--accent);
		border-radius: 14px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		color: var(--accent);
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.75rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.15s;
	}

	.drop-overlay.visible {
		opacity: 1;
	}

	.upload-row {
		display: flex;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}

	/* accent-tinted icon tile for the upload control */
	.upload-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.75rem 0.35rem 0.35rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface-2);
		font-size: 0.75rem;
		color: var(--muted);
		cursor: pointer;
		font-family: 'JetBrains Mono', monospace;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		transition:
			border-color 0.15s,
			color 0.15s;
	}
	.upload-btn :global(svg) {
		padding: 0.3rem;
		box-sizing: content-box;
		width: 14px;
		height: 14px;
		border-radius: 6px;
		background: var(--accent-glow);
		color: var(--accent);
	}

	.upload-btn:hover {
		border-color: var(--accent);
		color: var(--text);
	}

	/* ── misc form bits ────────────────────────────────────────────────────── */
	.text-input {
		border-radius: 8px;
	}
	.ghost-hint {
		background: none;
		border: none;
		border-radius: 6px;
		color: var(--muted);
		font-size: 0.75rem;
		cursor: pointer;
		padding: 0;
		text-align: left;
		letter-spacing: 0.02em;
		font-family: 'JetBrains Mono', monospace;
		transition: color 0.15s;
	}
	.ghost-hint:hover {
		color: var(--accent);
	}
	.btn-primary {
		border-radius: 10px;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.8rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}
	.advanced {
		margin-top: 0.25rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface-2);
		padding: 0.6rem 0.9rem;
	}
	.advanced summary {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	/* ── output ─────────────────────────────────────────────────────────────── */
	.output-section {
		margin-top: 1.5rem;
		padding-top: 1.25rem;
		border-top: 1px solid var(--border);
	}
	.output-section::before {
		content: '02 · output';
		display: block;
		margin-bottom: 0.75rem;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.7rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--accent);
	}

	.output-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.75rem;
		gap: 0.75rem;
	}
	.output-header > span {
		white-space: nowrap;
	}
	.output-header > .btn-primary {
		width: auto;
		flex-shrink: 0;
		white-space: nowrap;
	}

	.type-badge {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.65rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--accent);
		background: var(--accent-glow);
		border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
		border-radius: 999px;
		padding: 2px 10px;
	}

	.output-actions {
		display: flex;
		gap: 0.5rem;
	}

	.btn-icon {
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		width: 2.1rem;
		height: 2.1rem;
		padding: 0;
		color: var(--muted);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		transition:
			border-color 0.15s,
			background 0.15s,
			color 0.15s;
	}

	.btn-icon:hover {
		border-color: var(--accent);
		background: var(--accent-glow);
		color: var(--accent);
	}

	/* Copy confirmation as a tooltip above the icon button, so the 36px
	   button keeps its size and the label cannot spill into its neighbour. */
	.copy-btn {
		position: relative;
	}
	.copy-btn:has(.copied-tip) {
		color: var(--accent);
	}
	.copied-tip {
		position: absolute;
		bottom: calc(100% + 0.4rem);
		right: 0;
		padding: 0.2rem 0.45rem;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface-2);
		color: var(--accent);
		font-size: 0.65rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		font-family: 'JetBrains Mono', monospace;
		white-space: nowrap;
		pointer-events: none;
	}

	.output-section .output-area {
		border-radius: 14px;
		background: var(--bg);
		padding: 1.1rem 1.25rem;
	}

	/* ── fetch results ──────────────────────────────────────────────────────── */
	.results-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.result-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 0.5rem 0.5rem 0.5rem 0.85rem;
		font-size: 0.825rem;
		color: var(--text);
	}
	.result-label {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.result-item > button {
		flex-shrink: 0;
	}

	:global(.spin) {
		animation: spin 0.6s linear infinite;
	}

	@media (max-width: 480px) {
		main {
			padding: 2rem 1rem 4rem;
		}

		.card-section {
			padding: 1.25rem;
		}

		.header-row {
			flex-wrap: wrap;
		}

		.auth-box {
			flex: 1;
			min-width: 0;
		}

		.auth-login {
			flex: 1;
			min-width: 0;
		}

		.auth-input {
			width: 100%;
			flex: 1;
			min-width: 0;
		}

		.output-header {
			flex-wrap: wrap;
			gap: 0.5rem;
		}

		.output-header > .btn-primary {
			width: 100%;
		}
	}
</style>
