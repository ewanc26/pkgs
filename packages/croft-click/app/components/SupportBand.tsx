import { Heart } from "lucide-react";

/** A quiet, single-row support strip: the message, one primary action, and alternatives. */
export function SupportBand() {
	return (
		<section className="mx-auto mb-16 flex w-full max-w-6xl flex-wrap items-center justify-between gap-6 rounded-2xl border border-line bg-surface px-7 py-6">
			<div className="flex max-w-xl items-start gap-4">
				<span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-glow text-accent-bright">
					<Heart size={16} aria-hidden="true" />
				</span>
				<div>
					<h2 className="text-base font-semibold tracking-tight text-text">Free for everyone, kept going by you.</h2>
					<p className="mt-1 text-sm leading-relaxed text-muted">
						No accounts, no ads, no tracking. If one of these saved you an afternoon, a tip keeps them
						maintained.
					</p>
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
				<a
					href="https://ko-fi.com/ewancroft"
					target="_blank"
					rel="noopener"
					className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-bg transition hover:bg-accent-bright"
				>
					Buy me a coffee
				</a>
				<a href="https://github.com/sponsors/ewanc26" target="_blank" rel="noopener" className="text-sm text-muted transition hover:text-text">
					Sponsor
				</a>
				<a href="https://liberapay.com/ewanc26/" target="_blank" rel="noopener" className="text-sm text-muted transition hover:text-text">
					Liberapay
				</a>
				<a href="https://github.com/ewanc26/pkgs" target="_blank" rel="noopener" className="text-sm text-muted transition hover:text-text">
					Star the repo
				</a>
			</div>
		</section>
	);
}
