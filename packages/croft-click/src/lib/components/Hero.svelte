<script lang="ts">
	import { ArrowDown, Download } from "@lucide/svelte";

	const DESKTOP_RELEASE_URL =
		"https://github.com/ewanc26/pkgs/releases/tag/croft-click-desktop/v0.1.1";

	/** Editorial hero: a left-aligned headline with the live-usage signal beside it. */
	let { usageLabel }: { usageLabel?: string } = $props();
</script>

<section class="relative mx-auto grid w-full max-w-6xl overflow-x-clip gap-10 px-6 pt-16 pb-14 md:grid-cols-[1.4fr_1fr] md:items-end md:pt-24">
	<div
		aria-hidden="true"
		class="pointer-events-none absolute -top-24 left-1/2 -z-10 h-[30rem] w-[min(900px,150%)] -translate-x-1/2 bg-[radial-gradient(ellipse_50%_50%_at_50%_50%,var(--color-accent-glow),transparent_70%)]"
	></div>

	<div>
		<p class="eyebrow mb-6 flex items-center gap-2.5">
			<span class="live-dot inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true"></span>
			Import tools for AT Protocol
		</p>
		<h1 class="text-[3.25rem] leading-[0.98] font-semibold tracking-[-0.055em] text-text sm:text-[5.5rem]">
			Your data,
			<br />
			<span class="bg-gradient-to-r from-text via-accent-bright to-accent bg-clip-text text-transparent">
				on the open web.
			</span>
		</h1>
	</div>

	<div class="flex flex-col gap-6">
		<p class="text-lg leading-relaxed text-muted">
			Move your data to the open social web. Free, open-source, and it runs in your browser: nothing uploaded,
			nothing tracked.
		</p>
		<div class="flex flex-wrap items-center gap-3">
			<a
				href="#tools"
				class="inline-flex items-center gap-2 rounded-full bg-text px-5 py-2.5 text-sm font-semibold text-bg transition hover:bg-accent-bright"
			>
				Browse tools <ArrowDown size={15} aria-hidden="true" />
			</a>
			<a
				href={DESKTOP_RELEASE_URL}
				target="_blank"
				rel="noopener"
				class="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-text transition hover:border-accent hover:text-accent-bright"
			>
				Download desktop app <Download size={15} aria-hidden="true" />
			</a>
			{#if usageLabel}<span class="font-mono text-xs text-faint">{usageLabel}</span>{/if}
		</div>
		<p class="font-mono text-xs text-faint">
			Desktop app for macOS, Windows and Linux (unsigned preview)
		</p>
	</div>
</section>
