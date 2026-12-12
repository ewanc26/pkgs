<script lang="ts">
	import { resolve } from '$app/paths';
	import { LandingPage } from '@ewanc26/landing-ui';
	import { Lock, RefreshCw, Smile, Sparkles } from '@lucide/svelte';
	import logo from '#lib/assets/logo.svg';

	const DESCRIPTION =
		'Turn a ZIP of images into a Colibri Social custom emoji pack, straight from your browser. Every PNG, WebP or GIF becomes an emoji named after its file.';
</script>

<svelte:head>
	<title>geode — Import a ZIP as a Colibri emoji pack</title>
	<meta name="description" content={DESCRIPTION} />
	<link rel="canonical" href="https://croft.click/geode" />
	<meta property="og:description" content={DESCRIPTION} />
	<meta name="twitter:description" content={DESCRIPTION} />
</svelte:head>

<LandingPage
	name="geode"
	{logo}
	logoAlt="geode"
	eyebrow="Open source · Runs in your browser"
	ctaHref={resolve('/import')}
	ctaLabel="Import a pack"
	ctaSub="Your images go straight from your browser to your own PDS."
	githubUrl="https://github.com/ewanc26/pkgs/tree/main/packages/geode"
	features={[
		{ icon: Smile, title: 'Named for you', description: '“Party Parrot.gif” becomes :party_parrot:. Clashing names get a suffix instead of being lost.' },
		{ icon: Sparkles, title: 'Bluemoji records', description: 'Written exactly as Colibri writes your own emoji, so they also work in other apps that read Bluemoji.' },
		{ icon: RefreshCw, title: 'Safe to repeat', description: 'Run the same ZIP again and nothing is duplicated. Emoji you already have under a name are never replaced unless you ask.' },
		{ icon: Lock, title: 'Privacy-first', description: 'The ZIP is read in your browser. Images go only to your own account.' }
	]}
	steps={[
		{ title: 'Sign in with ATProto', description: 'Use the account you use on Colibri. Nothing is stored by geode.' },
		{ title: 'Drop in a ZIP or image', description: 'PNG, WebP or GIF images of up to 128 KB each; anything else is skipped and listed. One image becomes one emoji.' },
		{ title: 'Review', description: 'Name the pack and see which emoji are new, already there, or clash with one you have.' },
		{ title: 'Import', description: 'geode uploads each image and adds it to the pack. Find it in Colibri under Settings → My emoji packs.' }
	]}
	siblings={[
		{ name: 'Malachite', url: 'https://croft.click/malachite', description: 'Import your music listening history into Teal.' },
		{ name: 'Opal', url: 'https://croft.click/opal', description: 'Convert Twitter, Mastodon, Threads, and Nostr posts to Bluesky.' },
		{ name: 'Jasper', url: 'https://croft.click/jasper', description: 'Import Instagram photos, stories, and videos to Grain or Spark.' },
		{ name: 'rock-tumbl', url: 'https://croft.click/rock-tumbl', description: 'Convert Tumblr blog exports into Standard.site documents.' }
	]}
>
	{#snippet heading()}
		Your emoji ZIP,<br />as a Colibri pack.
	{/snippet}

	{#snippet sub()}
		geode turns a folder of images into a custom emoji pack on
		<a href="https://colibri.social" target="_blank" rel="noopener">Colibri Social</a>, stored in
		your own AT Protocol account.
	{/snippet}
</LandingPage>
