import { useCallback, useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import type { ToolkitUsageSummary, ToolStats } from "../lib/toolkit-usage";
import { LoadingBar, PanelHeader, RetryError } from "./PanelHeader";
import { LogoBox } from "./StatsCard";

/** Aggregate toolkit usage, read from the cached same-origin summary API. */
export function ToolkitStatsCard() {
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [summary, setSummary] = useState<ToolkitUsageSummary | null>(null);

	const fetchStats = useCallback(async () => {
		setLoading(true);
		setError("");
		try {
			const response = await fetch("/api/toolkit-usage");
			if (!response.ok) throw new Error(`Usage API returned ${response.status}`);
			setSummary((await response.json()) as ToolkitUsageSummary);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		fetchStats();
	}, [fetchStats]);

	const totalRecords = summary?.totalRecords ?? 0;

	return (
		<div className="panel flex-1 p-6">
			<PanelHeader
				icon={BarChart3}
				label="Toolkit usage"
				loading={loading}
				onRefresh={fetchStats}
				refreshLabel="Refresh toolkit usage"
			/>

			{error ? (
				<RetryError message="Failed to load usage stats." onRetry={fetchStats} />
			) : loading && !summary ? (
				<LoadingBar>Fetching records from PDS…</LoadingBar>
			) : !summary || totalRecords === 0 ? (
				<p className="py-8 text-center text-sm text-muted">No toolkit usage records yet.</p>
			) : (
				<>
					<div className="mb-7 flex flex-wrap items-baseline gap-x-3 gap-y-1">
						<span className="text-4xl font-bold tracking-tight text-accent tabular-nums">
							{totalRecords.toLocaleString()}
						</span>
						<span className="text-[0.7rem] tracking-wider text-muted uppercase">
							usage records across {summary.totalRepositories.toLocaleString()}{" "}
							{summary.totalRepositories === 1 ? "repository" : "repositories"}
							{summary.partial && " · partial index"}
						</span>
					</div>

					<div className="flex flex-col gap-4 border-t border-line pt-5">
						{summary.toolStats.map((tool) => (
							<ToolRow key={tool.type} tool={tool} />
						))}
					</div>
				</>
			)}
		</div>
	);
}

function ToolRow({ tool }: { tool: ToolStats }) {
	const modes = tool.modes
		? Object.entries(tool.modes).sort(([, a], [, b]) => b - a)
		: [];

	return (
		<div className="flex items-start justify-between gap-3">
			<div className="flex min-w-0 items-start gap-3">
				<LogoBox src={`/${tool.slug}.svg`} alt={tool.name} accent={tool.accent} />
				<div className="flex min-w-0 flex-col gap-1">
					<span className="text-sm font-medium text-text">{tool.name}</span>
					{tool.total > 0 && (
						<span className="font-mono text-[0.7rem] text-muted tabular-nums">
							{tool.total.toLocaleString()} {tool.metricLabel}
						</span>
					)}
					{modes.length > 0 && (
						<div className="mt-0.5 flex flex-wrap gap-1.5">
							{modes.map(([mode, n]) => (
								<span
									key={mode}
									className="rounded border border-line bg-surface px-1.5 py-px font-mono text-[0.62rem] whitespace-nowrap text-muted"
								>
									{mode} ×{n}
								</span>
							))}
						</div>
					)}
					{tool.sharedCount ? (
						<span className="font-mono text-[0.7rem] text-muted">
							{tool.sharedCount} shared to Bluesky
						</span>
					) : null}
				</div>
			</div>
			<div className="flex shrink-0 flex-col items-end">
				<span className="font-mono text-base font-semibold text-text tabular-nums">{tool.count}</span>
				<span className="text-[0.62rem] tracking-wider text-muted uppercase">sessions</span>
			</div>
		</div>
	);
}
