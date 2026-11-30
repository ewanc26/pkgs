export function SiteHeader() {
	return (
		<header className="sticky top-0 z-20 border-b border-line/60 bg-bg/70 backdrop-blur-xl">
			<div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-6">
				<a href="/" className="group flex items-center gap-2.5">
					<span className="grid h-7 w-7 place-items-center rounded-lg bg-text text-bg transition group-hover:bg-accent-bright">
						<img src="/favicon.svg" alt="" width={16} height={16} />
					</span>
					<span className="font-semibold tracking-tight text-text">croft.click</span>
				</a>
				<nav aria-label="Site" className="flex items-center gap-1 text-sm">
					<a
						href="#tools"
						className="rounded-md px-3 py-1.5 text-muted transition hover:bg-surface-2 hover:text-text"
					>
						Tools
					</a>
					<a
						href="https://github.com/ewanc26/pkgs"
						target="_blank"
						rel="noopener"
						className="rounded-md px-3 py-1.5 text-muted transition hover:bg-surface-2 hover:text-text"
					>
						Source
					</a>
					<a
						href="https://ko-fi.com/ewancroft"
						target="_blank"
						rel="noopener"
						className="ml-2 rounded-md bg-text px-3.5 py-1.5 font-medium text-bg transition hover:bg-accent-bright"
					>
						Support
					</a>
				</nav>
			</div>
		</header>
	);
}
