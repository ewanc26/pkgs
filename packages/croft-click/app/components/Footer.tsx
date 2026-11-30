export function Footer() {
	return (
		<footer className="mx-auto mt-6 w-full max-w-6xl border-t border-line pt-10 pb-12">
			<div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
				<div>
					<p className="font-semibold tracking-tight text-text">croft.click</p>
					<p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
						A directory of AT Protocol import tools by Ewan Croft. Free and open source.
					</p>
				</div>
				<div className="flex flex-col gap-2 text-sm">
					<span className="eyebrow mb-1">Project</span>
					<a href="https://github.com/ewanc26/pkgs" target="_blank" rel="noopener" className="text-muted hover:text-text">Source code</a>
					<a href="https://ewancroft.uk/support" target="_blank" rel="noopener" className="text-muted hover:text-text">Support</a>
					<a href="/llms.txt" className="text-muted hover:text-text">llms.txt</a>
				</div>
				<div className="flex flex-col gap-2 text-sm">
					<span className="eyebrow mb-1">Legal</span>
					<a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener" className="text-muted hover:text-text">AGPL-3.0</a>
					<a href="https://atproto.com/about/trademarks/atproto-trademark-policy" target="_blank" rel="noopener" className="text-muted hover:text-text">Trademark policy</a>
				</div>
			</div>
			<p className="mt-10 max-w-[70ch] text-xs leading-relaxed text-faint">
				“AT Protocol” and “atproto” are trademarks of Bluesky Social PBC. croft.click is an independent project,
				not affiliated with or endorsed by Bluesky Social PBC.
			</p>
		</footer>
	);
}
