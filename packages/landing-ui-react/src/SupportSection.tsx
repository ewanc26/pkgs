import { ArrowUpRight, Heart, Star } from "lucide-react";

export interface SupportSectionProps {
	/** Project name, used in the copy. */
	name: string;
	/** Ko-fi one-off tip link. */
	kofiUrl?: string;
	/** GitHub Sponsors link. */
	sponsorsUrl?: string;
	/** Liberapay recurring-donation link. */
	liberapayUrl?: string;
	/** Repo link, used for the "star it instead" alternative. */
	githubUrl?: string;
}

const DEFAULTS = {
	kofiUrl: "https://ko-fi.com/ewancroft",
	sponsorsUrl: "https://github.com/sponsors/ewanc26",
	liberapayUrl: "https://liberapay.com/ewanc26/",
};

export function SupportSection({
	name,
	kofiUrl = DEFAULTS.kofiUrl,
	sponsorsUrl = DEFAULTS.sponsorsUrl,
	liberapayUrl = DEFAULTS.liberapayUrl,
	githubUrl,
}: SupportSectionProps) {
	return (
		<section className="relative rounded-xl border border-line bg-surface px-8 pt-8 pb-7 text-center">
			<span className="mx-auto mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-bg text-accent">
				<Heart size={18} aria-hidden="true" />
			</span>
			<h2 className="mb-2 text-lg font-medium tracking-tight text-text">{name} is free, and staying that way</h2>
			<p className="mx-auto mb-5 max-w-[46ch] text-sm leading-relaxed text-muted">
				No ads, no accounts, no tracking — just a tool that does the job and gets out of the way. If it saved
				you an afternoon, chipping in helps keep it maintained.
			</p>

			<div className="flex flex-wrap items-center justify-center gap-2.5">
				<a
					href={kofiUrl}
					target="_blank"
					rel="noopener"
					className="inline-flex items-center gap-1.5 rounded-md border border-accent bg-accent px-4 py-2 text-sm font-semibold text-bg"
				>
					<Heart size={14} aria-hidden="true" /> Buy me a coffee
				</a>
				<a
					href={sponsorsUrl}
					target="_blank"
					rel="noopener"
					className="inline-flex items-center gap-1.5 rounded-md border border-line bg-bg px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text"
				>
					Sponsor monthly <ArrowUpRight size={14} aria-hidden="true" />
				</a>
				<a
					href={liberapayUrl}
					target="_blank"
					rel="noopener"
					className="inline-flex items-center gap-1.5 rounded-md border border-line bg-bg px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text"
				>
					Donate on Liberapay <ArrowUpRight size={14} aria-hidden="true" />
				</a>
			</div>

			<p className="mt-5 mb-0 text-xs text-faint">
				Rather not?{" "}
				{githubUrl ? (
					<a href={githubUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 underline">
						<Star size={11} aria-hidden="true" /> Star the repo
					</a>
				) : (
					"A star on the repo"
				)}{" "}
				or a word to someone who'd use it helps just as much.
			</p>
		</section>
	);
}
