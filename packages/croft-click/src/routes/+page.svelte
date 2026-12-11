<script lang="ts">
	import { coreProjects, extraProjects } from "../lib/data/projects";
	import Footer from "../lib/components/Footer.svelte";
	import Hero from "../lib/components/Hero.svelte";
	import PairingGraph from "../lib/components/PairingGraph.svelte";
	import ProjectCard from "../lib/components/ProjectCard.svelte";
	import SectionHeader from "../lib/components/SectionHeader.svelte";
	import SiteHeader from "../lib/components/SiteHeader.svelte";
	import StatsCard from "../lib/components/StatsCard.svelte";
	import SupportBand from "../lib/components/SupportBand.svelte";
	import ToolkitStatsCard from "../lib/components/ToolkitStatsCard.svelte";

	const DESCRIPTION =
		"AT Protocol import tools — move your data from Instagram, Last.fm, and Spotify to the open social web.";

	// Rendered from static/og.svg by scripts/render-og.mjs.
	const OG_IMAGE = "https://croft.click/og.png";
	const OG_IMAGE_ALT =
		'The croft.click logo, a seven-sided cut gem, above the tagline "Free AT Protocol tools that run in your browser" and the logos of its seven tools.';
</script>

<svelte:head>
	<title>croft.click</title>
	<meta name="description" content={DESCRIPTION} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://croft.click" />
	<meta property="og:title" content="croft.click" />
	<meta property="og:description" content={DESCRIPTION} />
	<meta property="og:image" content={OG_IMAGE} />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="675" />
	<meta property="og:image:alt" content={OG_IMAGE_ALT} />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="croft.click" />
	<meta name="twitter:description" content={DESCRIPTION} />
	<meta name="twitter:image" content={OG_IMAGE} />
	<meta name="twitter:image:alt" content={OG_IMAGE_ALT} />
</svelte:head>

<div class="flex min-h-screen flex-col">
	<SiteHeader />

	<main class="flex flex-col px-6 pb-8">
		<Hero />

		<div class="mx-auto mb-16 grid w-full max-w-6xl grid-cols-1 items-stretch gap-5 md:grid-cols-2">
			<StatsCard />
			<ToolkitStatsCard />
		</div>

		<section id="tools" class="scroll-mt-24">
			<SectionHeader index="01" title="Core tools" note={`${coreProjects.length} import tools`} />
			<div class="mx-auto mb-16 grid w-full max-w-6xl grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
				{#each coreProjects as project (project.slug)}
					<ProjectCard {project} />
				{/each}
			</div>
		</section>

		<section>
			<SectionHeader index="02" title="Also" note={`${extraProjects.length} more`} />
			<div class="mx-auto mb-16 grid w-full max-w-6xl grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
				{#each extraProjects as project (project.slug)}
					<ProjectCard {project} />
				{/each}
			</div>
		</section>

		<section>
			<SectionHeader index="03" title="How they connect" note="drag to pan, arrows to move" />
			<PairingGraph />
		</section>

		<SupportBand />

		<Footer />
	</main>
</div>
