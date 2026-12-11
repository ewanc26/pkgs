<script lang="ts">
	import { ArrowUpRight } from "@lucide/svelte";
	import type { Project } from "../data/projects";

	/** A tool tile: accent-tinted logo block, the tool's promise, and a clear open action. */
	let { project }: { project: Project } = $props();
</script>

<article
	style="--accent: {project.accent}"
	class="group relative flex flex-col overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface transition duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 hover:border-[color-mix(in_srgb,var(--accent)_55%,transparent)] hover:shadow-[0_24px_48px_-24px_color-mix(in_srgb,var(--accent)_45%,transparent)]"
>
	<a
		href={project.url}
		rel="noopener"
		aria-label="Open {project.name}"
		class="relative flex h-44 items-center justify-between overflow-hidden px-6 bg-surface-2 [background-image:radial-gradient(120%_90%_at_0%_0%,color-mix(in_srgb,var(--accent)_34%,transparent),transparent_60%)]"
	>
		<img
			src={project.logo}
			alt=""
			class="relative z-10 h-20 w-20 object-contain transition duration-500 group-hover:scale-105 group-hover:rotate-3"
		/>
		<span aria-hidden="true" class="font-mono text-[0.68rem] tracking-[0.16em] text-muted uppercase">
			{project.name}
		</span>
	</a>
	<div class="flex flex-1 flex-col gap-3 p-6">
		<h3 class="text-[1.05rem] leading-snug font-semibold text-text">{project.heading}</h3>
		<p class="flex-1 text-sm leading-relaxed text-muted">{project.description}</p>
		<a
			href={project.url}
			rel="noopener"
			class="mt-2 inline-flex items-center gap-1 text-sm font-medium text-[color-mix(in_srgb,var(--accent)_70%,white)] transition group-hover:gap-2"
		>
			Open {project.name} <ArrowUpRight size={15} aria-hidden="true" />
		</a>
	</div>
</article>
