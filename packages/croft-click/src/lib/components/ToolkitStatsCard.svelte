<script lang="ts">
	import { onMount } from "svelte";
	import { ChartColumn } from "@lucide/svelte";
	import type { ToolkitUsageSummary } from "../toolkit-usage";
	import LoadingBar from "./LoadingBar.svelte";
	import LogoBox from "./LogoBox.svelte";
	import PanelHeader from "./PanelHeader.svelte";
	import RetryError from "./RetryError.svelte";

	let loading = $state(true);
	let error = $state("");
	let summary = $state<ToolkitUsageSummary | null>(null);

	/** Aggregate toolkit usage, read from the cached same-origin summary API. */
	async function fetchStats() {
		loading = true;
		error = "";
		try {
			const response = await fetch("/api/toolkit-usage");
			if (!response.ok) throw new Error(`Usage API returned ${response.status}`);
			summary = (await response.json()) as ToolkitUsageSummary;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	onMount(fetchStats);

	const totalRecords = $derived(summary?.totalRecords ?? 0);
</script>

<div class="panel flex-1 p-6">
	<PanelHeader
		icon={ChartColumn}
		label="Toolkit usage"
		{loading}
		onRefresh={fetchStats}
		refreshLabel="Refresh toolkit usage"
	/>

	{#if error}
		<RetryError message="Failed to load usage stats." onRetry={fetchStats} />
	{:else if loading && !summary}
		<LoadingBar label="Fetching records from PDS…" />
	{:else if !summary || totalRecords === 0}
		<p class="py-8 text-center text-sm text-muted">No toolkit usage records yet.</p>
	{:else}
		<div class="mb-7 flex flex-wrap items-baseline gap-x-3 gap-y-1">
			<span class="text-4xl font-bold tracking-tight text-accent tabular-nums">
				{totalRecords.toLocaleString()}
			</span>
			<span class="text-[0.7rem] tracking-wider text-muted uppercase">
				usage records across {summary.totalRepositories.toLocaleString()}
				{summary.totalRepositories === 1 ? "repository" : "repositories"}
				{#if summary.partial} · partial index{/if}
			</span>
		</div>

		<div class="flex flex-col gap-4 border-t border-line pt-5">
			{#each summary.toolStats as tool (tool.type)}
				{@const modes = tool.modes ? Object.entries(tool.modes).sort(([, a], [, b]) => b - a) : []}
				<div class="flex items-start justify-between gap-3">
					<div class="flex min-w-0 items-start gap-3">
						<LogoBox src="/{tool.slug}.svg" alt={tool.name} accent={tool.accent} />
						<div class="flex min-w-0 flex-col gap-1">
							<span class="text-sm font-medium text-text">{tool.name}</span>
							{#if tool.total > 0}
								<span class="font-mono text-[0.7rem] text-muted tabular-nums">
									{tool.total.toLocaleString()} {tool.metricLabel}
								</span>
							{/if}
							{#if modes.length > 0}
								<div class="mt-0.5 flex flex-wrap gap-1.5">
									{#each modes as [mode, n] (mode)}
										<span
											class="rounded border border-line bg-surface px-1.5 py-px font-mono text-[0.62rem] whitespace-nowrap text-muted"
										>
											{mode} ×{n}
										</span>
									{/each}
								</div>
							{/if}
							{#if tool.sharedCount}
								<span class="font-mono text-[0.7rem] text-muted">{tool.sharedCount} shared to Bluesky</span>
							{/if}
						</div>
					</div>
					<div class="flex shrink-0 flex-col items-end">
						<span class="font-mono text-base font-semibold text-text tabular-nums">{tool.count}</span>
						<span class="text-[0.62rem] tracking-wider text-muted uppercase">sessions</span>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
