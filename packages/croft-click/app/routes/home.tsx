import type { ReactNode } from "react";
import { coreProjects, extraProjects } from "../lib/data/projects";
import { Footer } from "../components/Footer";
import { Hero } from "../components/Hero";
import { PairingGraph } from "../components/PairingGraph";
import { ProjectCard } from "../components/ProjectCard";
import { SiteHeader } from "../components/SiteHeader";
import { StatsCard } from "../components/StatsCard";
import { SupportBand } from "../components/SupportBand";
import { ToolkitStatsCard } from "../components/ToolkitStatsCard";

const DESCRIPTION =
	"AT Protocol import tools — move your data from Instagram, Last.fm, and Spotify to the open social web.";

// Rendered from public/og.svg by scripts/render-og.mjs.
const OG_IMAGE = "https://croft.click/og.png";
const OG_IMAGE_ALT =
	"The croft.click logo, a seven-sided cut gem, above the tagline \"Free AT Protocol tools that run in your browser\" and the logos of its seven tools.";

export function meta() {
	return [
		{ title: "croft.click" },
		{ name: "description", content: DESCRIPTION },
		{ property: "og:type", content: "website" },
		{ property: "og:url", content: "https://croft.click" },
		{ property: "og:title", content: "croft.click" },
		{ property: "og:description", content: DESCRIPTION },
		{ property: "og:image", content: OG_IMAGE },
		{ property: "og:image:type", content: "image/png" },
		{ property: "og:image:width", content: "1200" },
		{ property: "og:image:height", content: "675" },
		{ property: "og:image:alt", content: OG_IMAGE_ALT },
		{ name: "twitter:card", content: "summary_large_image" },
		{ name: "twitter:title", content: "croft.click" },
		{ name: "twitter:description", content: DESCRIPTION },
		{ name: "twitter:image", content: OG_IMAGE },
		{ name: "twitter:image:alt", content: OG_IMAGE_ALT },
	];
}

/** A numbered section header: index, title, count and a hairline that runs out. */
function SectionHeader({ index, title, note }: { index: string; title: string; note?: ReactNode }) {
	return (
		<header className="mx-auto mb-7 flex w-full max-w-6xl flex-wrap items-baseline gap-x-4 gap-y-1">
			<span className="font-mono text-xs text-accent">{index}</span>
			<h2 className="text-2xl font-semibold tracking-tight text-text">{title}</h2>
			{note && <span className="text-sm text-faint">{note}</span>}
			<span aria-hidden="true" className="mb-1.5 h-px min-w-12 flex-1 bg-gradient-to-r from-line to-transparent" />
		</header>
	);
}

export default function Home() {
	return (
		<div className="flex min-h-screen flex-col">
			<SiteHeader />

			<main className="flex flex-col px-6 pb-8">
				<Hero />

				<div className="mx-auto mb-16 grid w-full max-w-6xl grid-cols-1 items-stretch gap-5 md:grid-cols-2">
					<StatsCard />
					<ToolkitStatsCard />
				</div>

				<section id="tools" className="scroll-mt-24">
					<SectionHeader index="01" title="Core tools" note={`${coreProjects.length} import tools`} />
					<div className="mx-auto mb-16 grid w-full max-w-6xl grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
						{coreProjects.map((project) => (
							<ProjectCard key={project.slug} project={project} />
						))}
					</div>
				</section>

				<section>
					<SectionHeader index="02" title="Also" note={`${extraProjects.length} more`} />
					<div className="mx-auto mb-16 grid w-full max-w-6xl grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
						{extraProjects.map((project) => (
							<ProjectCard key={project.slug} project={project} />
						))}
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
	);
}
