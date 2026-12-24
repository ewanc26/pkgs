<script lang="ts">
	import { resolve } from '$app/paths';
	import { LandingPage } from '@ewanc26/landing-ui';
	import { FileDown, Lock, SlidersHorizontal, UserRound } from '@lucide/svelte';
	import logo from '#lib/assets/logo.svg';

	const DESCRIPTION =
		'Build a Wii or Wii U era Mii in your browser and keep it as a record on your own AT Protocol account. Import and export .rcd and .ffsd files.';
</script>

<svelte:head>
	<title>@mii — Wii and Wii U Miis on your PDS</title>
	<meta name="description" content={DESCRIPTION} />
	<link rel="canonical" href="https://croft.click/mii" />
	<meta property="og:description" content={DESCRIPTION} />
	<meta name="twitter:description" content={DESCRIPTION} />
</svelte:head>

<LandingPage
	name="@mii"
	{logo}
	logoAlt="@mii"
	eyebrow="Open source · Runs in your browser"
	ctaHref={resolve('/editor')}
	ctaLabel="Open the editor"
	ctaSub="No account needed to build one. Sign in to keep your Miis."
	githubUrl="https://github.com/ewanc26/pkgs/tree/main/packages/mii"
	features={[
		{ icon: SlidersHorizontal, title: 'The real ranges', description: 'Every part and slider offers exactly the values the Wii or Wii U format can store, and greys out the rest.' },
		{ icon: UserRound, title: 'Records on your PDS', description: 'Each Mii is a click.croft.mii.character record in your own account, with one marked as “my Mii”.' },
		{ icon: FileDown, title: 'Bring one in, take one out', description: 'Import and export the .rcd (Wii) and .ffsd (Wii U) files. Converting between them tells you what is lost.' },
		{ icon: Lock, title: 'Private by default', description: 'The Mii ID, system ID and creator MAC in a console file are dropped when you import. They are never written to your account.' }
	]}
	steps={[
		{ title: 'Pick Wii or Wii U', description: 'This sets which parts and ranges apply. Switching converts your Mii and lists anything the other format cannot keep.' },
		{ title: 'Build it', description: 'Choose parts from grids (Wii U parts are in the in-game editor order), then adjust colour, size, rotation and position.' },
		{ title: 'Sign in to save', description: 'Sign in with AT Protocol OAuth to list, save, duplicate and delete your Miis.' },
		{ title: 'Export', description: 'Download a .rcd or .ffsd for another tool or a console. No exported file has been tried on a console yet.' }
	]}
	siblings={[
		{ name: 'geode', url: 'https://croft.click/geode', description: 'Import a ZIP of images as a Colibri emoji pack.' },
		{ name: 'Malachite', url: 'https://croft.click/malachite', description: 'Import your music listening history into Teal.' },
		{ name: 'Opal', url: 'https://croft.click/opal', description: 'Convert Twitter, Mastodon, Threads, and Nostr posts to Bluesky.' }
	]}
>
	{#snippet heading()}
		Your Mii,<br />on your own account.
	{/snippet}

	{#snippet sub()}
		Build a Wii or Wii U era Mii and store it as an
		<a href="https://atproto.com" target="_blank" rel="noopener">AT Protocol</a> record.
	{/snippet}
</LandingPage>
