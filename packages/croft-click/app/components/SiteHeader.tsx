export function SiteHeader() {
	return (
		<header className="sticky top-4 z-20 px-4">
			<div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-2 rounded-full border border-line bg-bg/75 pr-1.5 pl-3 sm:gap-4 sm:pl-4 shadow-[0_18px_40px_-24px_rgb(0_0_0_/_0.9)] backdrop-blur-xl">
				<a href="/" className="group flex items-center gap-2.5">
					<span className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-surface-2 transition group-hover:border-accent">
						<img src="/logo.svg" alt="" width={20} height={20} />
					</span>
					<span className="font-semibold tracking-tight text-text">croft.click</span>
				</a>
				<nav aria-label="Site" className="flex items-center gap-1 text-sm">
					<a
						href="#tools"
						className="rounded-full px-3.5 py-1.5 text-muted transition hover:bg-surface-2 hover:text-text"
					>
						Tools
					</a>
					<a
						href="https://github.com/ewanc26/pkgs"
						target="_blank"
						rel="noopener"
						className="rounded-full px-3.5 py-1.5 text-muted transition hover:bg-surface-2 hover:text-text max-sm:hidden"
					>
						Source
					</a>
					<a
						href="https://ko-fi.com/ewancroft"
						target="_blank"
						rel="noopener"
						className="ml-1 rounded-full bg-text sm:ml-2 px-4 py-1.5 font-medium text-bg transition hover:bg-accent-bright"
					>
						Support
					</a>
				</nav>
			</div>
		</header>
	);
}
