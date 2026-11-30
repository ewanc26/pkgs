import { useCallback, useEffect, useState } from "react";
import { Activity, MessageSquare, Users, type LucideIcon } from "lucide-react";
import { projects } from "../lib/data/projects";
import { LoadingBar, PanelHeader, RetryError } from "./PanelHeader";

interface LinkStats {
	records: number;
	distinct_dids: number;
}

interface ProjectStats {
	totalMentions: number;
	uniqueUsers: number;
}

interface Totals {
	totalMentions: number;
	uniqueUsers: number;
}

/** Live Bluesky backlinks per tool, from the Constellation index. */
export function StatsCard() {
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [totals, setTotals] = useState<Totals>({ totalMentions: 0, uniqueUsers: 0 });
	const [breakdown, setBreakdown] = useState<Record<string, ProjectStats>>({});

	const fetchStats = useCallback(async () => {
		setLoading(true);
		setError("");
		try {
			const results = await Promise.all(
				projects.map(async (p) => {
					// /links/all gives a breakdown of how people link to each project.
					const res = await fetch(
						`https://constellation.microcosm.blue/links/all?target=${encodeURIComponent(p.url)}`,
					);
					if (!res.ok) throw new Error(`Failed to fetch stats for ${p.name}`);
					const data = await res.json();
					return { slug: p.slug, data };
				}),
			);

			const next: Record<string, ProjectStats> = {};
			let totalMentions = 0;
			let uniqueUsers = 0;

			for (const { slug, data } of results) {
				let pMentions = 0;
				let pUsers = 0;

				// Bluesky posts are the primary usage signal Constellation indexes.
				const postLinks = data.links?.["app.bsky.feed.post"];
				if (postLinks) {
					for (const path in postLinks) {
						const stats = postLinks[path] as LinkStats;
						pMentions += stats.records;
						// Max across paths (facets vs embeds) as a per-project unique-user proxy.
						pUsers = Math.max(pUsers, stats.distinct_dids);
					}
				}

				next[slug] = { totalMentions: pMentions, uniqueUsers: pUsers };
				totalMentions += pMentions;
				uniqueUsers += pUsers;
			}

			setBreakdown(next);
			setTotals({ totalMentions, uniqueUsers });
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		fetchStats();
	}, [fetchStats]);

	return (
		<div className="panel flex-1 p-6">
			<PanelHeader
				icon={Activity}
				label="Live network activity"
				loading={loading}
				onRefresh={fetchStats}
				refreshLabel="Refresh network stats"
			/>

			{error ? (
				<RetryError message="Failed to load network stats." onRetry={fetchStats} />
			) : loading && totals.totalMentions === 0 ? (
				<LoadingBar>Querying Constellation backlink index…</LoadingBar>
			) : (
				<>
					<div className="mb-8 grid grid-cols-2 gap-6">
						<Headline value={totals.totalMentions} label="Total mentions" icon={MessageSquare} />
						<Headline value={totals.uniqueUsers} label="Unique users" icon={Users} highlight />
					</div>

					<div className="flex flex-col gap-3.5 border-t border-line pt-5">
						{projects.map((project) => {
							const stats = breakdown[project.slug];
							if (!stats || stats.totalMentions === 0) return null;
							return (
								<div key={project.slug} className="flex items-center justify-between">
									<div className="flex items-center gap-3 text-sm font-medium text-text">
										<LogoBox src={project.logo} alt={project.name} accent={project.accent} />
										{project.name}
									</div>
									<div className="flex items-center gap-1.5 font-mono text-xs text-muted tabular-nums">
										<span title="Total posts linking to this tool">{stats.totalMentions}</span>
										<span className="opacity-20">/</span>
										<span className="text-accent" title="Unique identities using this tool">
											{stats.uniqueUsers}
										</span>
									</div>
								</div>
							);
						})}
					</div>
				</>
			)}

			<p className="mt-6 text-center text-[0.6rem] tracking-wider text-muted uppercase">
				Indexed by{" "}
				<a
					href="https://constellation.microcosm.blue"
					target="_blank"
					rel="noopener"
					className="text-text underline decoration-line underline-offset-2 transition hover:text-accent hover:decoration-accent"
				>
					Constellation
				</a>
			</p>
		</div>
	);
}

export function Headline({
	value,
	label,
	icon: Icon,
	highlight,
}: {
	value: number;
	label: string;
	icon: LucideIcon;
	highlight?: boolean;
}) {
	return (
		<div className="flex flex-col items-center gap-1 text-center">
			<div className={`text-4xl font-bold tracking-tight tabular-nums ${highlight ? "text-accent" : "text-text"}`}>
				{value}
			</div>
			<div className="flex items-center gap-1.5 text-[0.68rem] tracking-wider text-muted uppercase">
				<Icon size={12} aria-hidden={true} />
				{label}
			</div>
		</div>
	);
}

export function LogoBox({ src, alt, accent }: { src: string; alt: string; accent: string }) {
	return (
		<span
			className="grid h-6 w-6 shrink-0 place-items-center rounded-md border"
			style={{
				background: `color-mix(in srgb, ${accent} 15%, var(--color-surface-2))`,
				borderColor: `color-mix(in srgb, ${accent} 30%, transparent)`,
			}}
		>
			<img src={src} alt={alt} width={14} height={14} />
		</span>
	);
}
