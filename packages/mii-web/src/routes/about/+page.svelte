<script lang="ts">
	import { resolve } from '$app/paths';
	import { ArrowLeft } from '@lucide/svelte';
</script>

<svelte:head>
	<title>About — @mii</title>
	<meta name="description" content="How the @mii editor works, what it stores in your account, what is not supported, and privacy details." />
	<link rel="canonical" href="https://croft.click/mii/about" />
	<meta property="og:url" content="https://croft.click/mii/about" />
	<meta property="og:title" content="About — @mii" />
</svelte:head>

<main>
	<a href={resolve('/')} class="back inline-flex items-center gap-1"><ArrowLeft size={13} /> Back</a>
	<h1>About @mii</h1>

	<section>
		<h2>Privacy &amp; data</h2>
		<p>There is no @mii server. The editor runs in your browser. Apart from loading this site, the only network requests are:</p>
		<ul>
			<li><strong>Finding your account</strong>: when you sign in, your handle is sent to Bluesky's resolver (<code>bsky.social</code>) even if your PDS is elsewhere, and your DID is looked up at <code>plc.directory</code> (or your own domain for <code>did:web</code>). Sign-in is handled by your PDS or its authorisation server.</li>
			<li><strong>Your PDS</strong>: sign-in (OAuth, so the editor never sees your password) and reading and writing your <code>click.croft.mii.character</code> records.</li>
		</ul>
		<p>
			Console files carry a Mii ID, a system ID and a creator MAC address. They identify your
			console and who made the Mii. They are dropped when you import a file and are never put in a
			record. Exported files get a fresh, ordinary Mii ID.
		</p>
		<p>
			Nothing from Pretendo or Nintendo is contacted. Importing a Mii from a Pretendo Network ID
			isn't offered: Pretendo's terms don't permit third-party API clients and its documented
			routes need a Nintendo console certificate. Import a <code>.ffsd</code> file instead.
		</p>
	</section>

	<section>
		<h2>Face library (optional)</h2>
		<p>
			Load <code>FFLResHigh.dat</code> from your own console and the preview and style pickers show your
			Mii's real head, as it would look on a Wii U. The body stays a drawing. The file stays in your browser until you
			remove it, and is never uploaded to a server or your PDS. Nintendo's textures and models are never bundled.
		</p>
	</section>

	<section>
		<h2>What is not supported yet</h2>
		<ul>
			<li><strong>Console testing.</strong> No file exported by this editor has been tried on a console.</li>
			<li><strong>A full 3D preview.</strong> Without a face library the portrait is a simplified drawing, and wrinkles and makeup aren't drawn. With one, your Mii's head is real and you can turn it round and try its 19 expressions, but the body is our own simplified drawing (whole body or head and shoulders) and doesn't turn and a Wii Mii's facial feature isn't drawn. PNG and GLB export and camera presets are not built yet.</li>
			<li><strong>Wii part order.</strong> The Wii's in-game ordering of parts isn't documented, so Wii grids are in numeric order. Wii U grids use the in-game order.</li>
			<li><strong>Wii → Wii U conversion isn't lossless for every Mii.</strong> A Wii facial feature has no known Wii U equivalent and is dropped; the editor tells you when that happens.</li>
		</ul>
	</section>

	<section id="trademarks">
		<h2>Trademarks</h2>
		<p>
			“Mii”, “Wii”, “Wii U” and “Nintendo” are trademarks of Nintendo. @mii uses the names to describe the
			characters and files it works with. It is an unofficial fan project: Nintendo did not make, sponsor or approve it.
		</p>
		<p>
			“AT Protocol” and “atproto” are trademarks of Bluesky Social PBC, which does not endorse @mii either. See the
			<a href="https://github.com/ewanc26/pkgs/blob/main/TRADEMARKS.md" target="_blank" rel="noopener">full trademark notice</a>.
		</p>
	</section>

	<section>
		<h2>Licence</h2>
		<p>AGPL-3.0-only. The Mii format notes are from public documentation (WiiBrew, 3dbrew and the Pretendo Nintendo Wiki). No Nintendo code or assets are included.</p>
	</section>
</main>

<style>
	main {
		max-width: 42rem;
		margin: 0 auto;
		padding: 1.5rem 1rem 3rem;
		display: grid;
		gap: 1.25rem;
	}
	.back {
		color: var(--text-muted);
		text-decoration: none;
	}
	h1 {
		font-size: 1.8rem;
	}
	h2 {
		font-size: 1.15rem;
		margin-bottom: 0.4rem;
	}
	p,
	li {
		line-height: 1.55;
		color: var(--text-muted);
	}
	ul {
		padding-left: 1.2rem;
		display: grid;
		gap: 0.5rem;
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.85em;
	}
</style>
