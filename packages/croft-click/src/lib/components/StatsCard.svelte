<script lang="ts">
	import { onMount } from "svelte";
	import { Activity, MessageSquare, Users } from "@lucide/svelte";
	import { projects } from "../data/projects";
	import Headline from "./Headline.svelte";
	import LoadingBar from "./LoadingBar.svelte";
	import LogoBox from "./LogoBox.svelte";
	import PanelHeader from "./PanelHeader.svelte";
	import RetryError from "./RetryError.svelte";

	interface LinkStats {
		records: number;
		distinct_dids: number;
	}

	interface ProjectStats {
		totalMentions: number;
		uniqueUsers: number;
	}

	let loading = $state(true);
	let error = $state("");
	let totals = $state({ totalMentions: 0, uniqueUsers: 0 });
	let breakdown = $state<Record<string, ProjectStats>>({});

	/** Live Bluesky backlinks per tool, from the Constellation index. */
	async function fetchStats() {
		loading = true;
		error = "";
		try {
			// Each project is counted across its current URL and any legacy subdomain that still redirects to it.
			const results = await Promise.all(
				projects.map(async (p) => {
					const targets = [p.url, ...(p.legacyUrls ?? [])];
					const datasets = await Promise.all(
						targets.map(async (target) => {
							// /links/all gives a breakdown of how people link to each target.
							const res = await fetch(
								`https://constellation.microcosm.blue/links/all?target=${encodeURIComponent(target)}`,
							);
							if (!res.ok) throw new Error(`Failed to fetch stats for ${p.name}`);
							return (await res.json()) as { links?: Record<string, Record<string, unknown>> };
						}),
					);
					return { slug: p.slug, datasets };
				}),
			);

			const next: Record<string, ProjectStats> = {};
			let totalMentions = 0;
			let uniqueUsers = 0;

			for (const { slug, datasets } of results) {
				let pMentions = 0;
				let pUsers = 0;

				for (const data of datasets) {
					// Bluesky posts are the primary usage signal Constellation indexes.
					const postLinks = data.links?.["app.bsky.feed.post"];
					if (postLinks) {
						for (const path in postLinks) {
							const stats = postLinks[path] as LinkStats;
							pMentions += stats.records;
							// Max across paths and hosts as a per-project unique-user proxy (a lower bound: DIDs can overlap).
							pUsers = Math.max(pUsers, stats.distinct_dids);
						}
					}
				}

				next[slug] = { totalMentions: pMentions, uniqueUsers: pUsers };
				totalMentions += pMentions;
				uniqueUsers += pUsers;
			}

			breakdown = next;
			totals = { totalMentions, uniqueUsers };
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	onMount(fetchStats);
</script>

<div class="panel flex-1 p-6">
	<PanelHeader
		icon={Activity}
		label="Live network activity"
		{loading}
		onRefresh={fetchStats}
		refreshLabel="Refresh network stats"
	/>

	{#if error}
		<RetryError message="Failed to load network stats." onRetry={fetchStats} />
	{:else if loading && totals.totalMentions === 0}
		<LoadingBar label="Querying Constellation backlink index…" />
	{:else}
		<div class="mb-8 grid grid-cols-2 gap-6">
			<Headline value={totals.totalMentions} label="Total mentions" icon={MessageSquare} />
			<Headline value={totals.uniqueUsers} label="Unique users" icon={Users} highlight />
		</div>

		<div class="flex flex-col gap-3.5 border-t border-line pt-5">
			{#each projects as project (project.slug)}
				{@const stats = breakdown[project.slug]}
				{#if stats && stats.totalMentions > 0}
					<div class="flex items-center justify-between">
						<div class="flex items-center gap-3 text-sm font-medium text-text">
							<LogoBox src={project.logo} alt={project.name} accent={project.accent} />
							{project.name}
						</div>
						<div class="flex items-center gap-1.5 font-mono text-xs text-muted tabular-nums">
							<span title="Total posts linking to this tool">{stats.totalMentions}</span>
							<span class="opacity-20">/</span>
							<span class="text-accent" title="Unique identities using this tool">{stats.uniqueUsers}</span>
						</div>
					</div>
				{/if}
			{/each}
		</div>
	{/if}

	<p class="mt-6 text-center text-[0.6rem] tracking-wider text-muted uppercase">
		Indexed by
		<a
			href="https://constellation.microcosm.blue"
			target="_blank"
			rel="noopener"
			class="text-text underline decoration-line underline-offset-2 transition hover:text-accent hover:decoration-accent"
		>
			Constellation
		</a>
	</p>
</div>
