<script lang="ts">
	import { resolve } from '$app/paths';
	import { ArrowLeft, Check, X } from '@lucide/svelte';
</script>

<svelte:head>
	<title>About — geode</title>
	<meta name="description" content="How geode works, what it writes to your account, privacy details, and licence information." />
	<link rel="canonical" href="https://croft.click/geode/about" />
	<meta property="og:url" content="https://croft.click/geode/about" />
	<meta property="og:title" content="About — geode" />
</svelte:head>

<main>
	<a href={resolve('/')} class="back inline-flex items-center gap-1"><ArrowLeft size={13} /> Back</a>

	<h1>About geode</h1>

	<!-- ── Privacy & data ─────────────────────────────────────────────────────── -->
	<section>
		<h2>Privacy &amp; data</h2>

		<div class="card">
			<div class="pill pill-good">No tracking</div>
			<div class="pill pill-good">No server</div>
			<div class="pill pill-good">Your own repo</div>
		</div>

		<p>
			Your ZIP is opened and read in your browser. Nothing is uploaded to geode; there is no
			geode server. The only network requests are:
		</p>
		<ul>
			<li>
				<strong>Your PDS</strong>: signing in (OAuth, so geode never sees your password),
				reading the emoji and packs you already have, and writing the new ones.
			</li>
			<li>
				<strong>Google Fonts</strong>: the layout loads Inter and JetBrains Mono.
			</li>
		</ul>
		<p>No cookies, no fingerprinting.</p>

		<h3>Permissions</h3>
		<p>Sign-in asks only for what an import writes:</p>
		<p>
			<code
				>atproto repo:blue.moji.collection.item repo:blue.moji.packs.pack
				repo:blue.moji.packs.packitem blob:image/* repo:click.croft.toolkit.use</code
			>
		</p>

		<h3>Toolkit usage logging</h3>
		<p>
			After an import, geode creates a record in your own repository using the
			<code>click.croft.toolkit.use</code> lexicon. It contains only the number of emoji imported
			and a timestamp, so you can track your activity across the croft.click suite. No images or
			names are included.
		</p>
	</section>

	<!-- ── What it does ──────────────────────────────────────────────────────── -->
	<section>
		<h2>What it does</h2>
		<ul class="check-list">
			<li><Check size={16} /> Every PNG, WebP or GIF of up to 128 KB in the ZIP, at any depth, becomes one emoji</li>
			<li><Check size={16} /> Names come from file names: “Party Parrot.gif” is <code>:party_parrot:</code></li>
			<li><Check size={16} /> Two files with the same name get a suffix (<code>party_parrot_2</code>)</li>
			<li><Check size={16} /> All of them go into one pack, named after the ZIP unless you rename it</li>
			<li><Check size={16} /> Running the same ZIP again keeps what is there and adds only what is missing</li>
		</ul>
		<p class="not-imported">
			<X size={16} /> <strong>Not imported:</strong> other file types, images over 128 KB, and
			files whose names have no letters or digits. An emoji you already have under the same name
			with a different image is left alone unless you choose to replace it.
		</p>

		<h3>Records written</h3>
		<p>
			geode writes <a href="https://colibri.social/docs/users/integrations/bluemoji" target="_blank" rel="noopener">Bluemoji</a>
			records, the same ones Colibri writes when you upload emoji yourself, so the pack shows up
			under Settings → My emoji packs and works in other apps that read Bluemoji:
		</p>
		<ul>
			<li><code>blue.moji.collection.item</code>: one per emoji, keyed by its name, with the image</li>
			<li><code>blue.moji.packs.pack</code>: the pack</li>
			<li><code>blue.moji.packs.packitem</code>: one per emoji in the pack</li>
		</ul>
		<p>
			Emoji for a Colibri Space are managed in Colibri by members with the Manage Space
			permission; geode imports into your own account only.
		</p>
	</section>

	<!-- ── CLI ───────────────────────────────────────────────────────────────── -->
	<section>
		<h2>Command line</h2>
		<p>geode also ships as a Node.js command-line tool. It signs you in through your browser:</p>
		<div class="code-block">
			<pre><code>npx @ewanc26/geode --login --handle you.bsky.social
npx @ewanc26/geode -i blobcats.zip --pack-name "Blob cats" --dry-run
npx @ewanc26/geode -i blobcats.zip --pack-name "Blob cats"</code></pre>
		</div>
	</section>

	<!-- ── Licence ───────────────────────────────────────────────────────────── -->
	<section>
		<h2>Licence</h2>
		<p>
			geode is free software under the
			<a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener">GNU AGPL v3.0</a>.
			Source on <a href="https://github.com/ewanc26/pkgs/tree/main/packages/geode" target="_blank" rel="noopener">GitHub</a>.
		</p>
	</section>
</main>

<style>
	main {
		max-width: 680px;
		margin: 0 auto;
		padding: 3rem 1.5rem 5rem;
	}

	.back {
		display: inline-block;
		font-size: 0.8rem;
		color: var(--muted);
		margin-bottom: 2rem;
		text-decoration: none;
		transition: color 0.15s;
	}

	.back:hover {
		color: var(--text);
	}

	h1 {
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--text);
		margin: 0 0 2.5rem;
	}

	section {
		margin-bottom: 2.75rem;
		padding-bottom: 2.75rem;
		border-bottom: 1px solid var(--border);
	}

	section:last-of-type {
		border-bottom: none;
	}

	h2 {
		font-size: 1rem;
		font-weight: 500;
		color: var(--text);
		margin: 0 0 1rem;
		letter-spacing: -0.01em;
	}

	h3 {
		font-size: 0.825rem;
		font-weight: 500;
		color: var(--muted);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		margin: 1.5rem 0 0.75rem;
	}

	h3:first-of-type {
		margin-top: 0;
	}

	p {
		font-size: 0.875rem;
		color: var(--muted);
		line-height: 1.7;
		margin: 0 0 0.75rem;
	}

	ul {
		padding-left: 1.25rem;
		margin: 0 0 0.75rem;
	}

	li {
		font-size: 0.875rem;
		color: var(--muted);
		line-height: 1.7;
		margin-bottom: 0.4rem;
	}

	strong {
		color: var(--text);
		font-weight: 500;
	}

	code {
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.82em;
		color: var(--accent);
		background: var(--surface-2);
		padding: 0.1em 0.35em;
		border-radius: 3px;
	}

	/* ── Code blocks ──────────────────────────────────────────────────────────── */
	.code-block {
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		overflow-x: auto;
		margin: 0 0 1rem;
	}

	.code-block pre {
		margin: 0;
		padding: 1rem 1.25rem;
	}

	.code-block code {
		background: none;
		padding: 0;
		font-size: 0.8rem;
		color: var(--text);
		line-height: 1.7;
	}

	/* ── Pills ──────────────────────────────────────────────────────────────── */
	.card {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1.25rem;
	}

	.pill {
		font-size: 0.72rem;
		font-family: 'JetBrains Mono', monospace;
		padding: 0.2rem 0.6rem;
		border-radius: 999px;
		border: 1px solid;
	}

	.pill-good {
		color: var(--accent);
		border-color: color-mix(in srgb, var(--accent) 35%, transparent);
		background: var(--accent-glow);
	}

	/* ── Check list ────────────────────────────────────────────────────────── */
	.check-list {
		list-style: none;
		padding: 0;
		margin: 0 0 1.5rem;
	}

	.check-list li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.4rem 0;
		color: var(--accent);
	}

	.not-imported {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--muted);
	}

	.not-imported strong {
		color: var(--text);
	}
</style>
