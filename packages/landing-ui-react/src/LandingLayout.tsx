import type { ReactNode } from "react";
import { ExternalLink, Heart } from "lucide-react";

export interface NavLink {
	label: string;
	href: string;
	external?: boolean;
}

export interface LandingLayoutProps {
	name: string;
	logo: string;
	logoAlt?: string;
	subtitle?: string;
	navLinks?: NavLink[];
	footerTagline: string;
	footerSourceUrl: string;
	footerAboutUrl?: string;
	/** Support hub link. Set to "" to hide the support links entirely. */
	supportUrl?: string;
	/** Directory of sibling tools. Set to "" to hide. */
	directoryUrl?: string;
	/** Show the AT Protocol trademark attribution. */
	showAtprotoNotice?: boolean;
	webVersion?: string;
	cliVersion?: string;
	children: ReactNode;
}

const SEP = <span aria-hidden="true" className="text-line">|</span>;

/** Header, page body and footer shared by every *-web tool. Fonts are the root's job. */
export function LandingLayout({
	name,
	logo,
	logoAlt = name,
	subtitle,
	navLinks = [],
	footerTagline,
	footerSourceUrl,
	footerAboutUrl = "/about",
	supportUrl = "https://ewancroft.uk/support",
	directoryUrl = "https://croft.click",
	showAtprotoNotice = true,
	webVersion,
	cliVersion,
	children,
}: LandingLayoutProps) {
	const year = new Date().getFullYear();

	return (
		<div className="flex min-h-screen flex-col">
			<header className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5">
				<a href="/" className="flex items-center gap-2.5">
					<span className="grid h-7 w-7 place-items-center">
						<img src={logo} alt={logoAlt} width={22} height={22} />
					</span>
					<span className="flex flex-col">
						<span className="font-mono text-sm tracking-wide text-text">{name}</span>
						{subtitle && <span className="text-xs text-muted">{subtitle}</span>}
					</span>
				</a>
				<div className="flex flex-wrap items-center gap-4 text-sm text-muted">
					{navLinks.length > 0 && (
						<nav className="flex items-center gap-4">
							{navLinks.map((link) =>
								link.external ? (
									<a
										key={link.label}
										href={link.href}
										target="_blank"
										rel="noopener"
										className="inline-flex items-center gap-1 hover:text-text"
									>
										{link.label} <ExternalLink size={11} aria-hidden="true" />
									</a>
								) : (
									<a key={link.label} href={link.href} className="hover:text-text">
										{link.label}
									</a>
								),
							)}
						</nav>
					)}
					{supportUrl && (
						<a
							href={supportUrl}
							target="_blank"
							rel="noopener"
							aria-label="Support"
							className="inline-flex items-center gap-1 hover:text-text"
						>
							<Heart size={12} aria-hidden="true" /> <span>Support</span>
						</a>
					)}
					{webVersion && cliVersion && (
						<div className="font-mono text-[0.65rem] text-faint">
							<span>web v{webVersion}</span> <span>--</span> <span>cli v{cliVersion}</span>
						</div>
					)}
				</div>
			</header>

			<div className="flex-1">{children}</div>

			<footer className="mx-auto flex w-full max-w-6xl flex-col items-center gap-2.5 border-t border-line px-6 pt-8 pb-10 font-mono text-xs text-muted">
				<div className="flex flex-wrap items-center justify-center gap-2">
					<span className="text-text">{name}</span>
					{SEP}
					<span>{footerTagline}</span>
					{SEP}
					<a href={footerSourceUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 hover:text-text">
						Source <ExternalLink size={10} aria-hidden="true" />
					</a>
					{SEP}
					<a href={footerAboutUrl} className="hover:text-text">
						Privacy
					</a>
					{directoryUrl && (
						<>
							{SEP}
							<a href={directoryUrl} target="_blank" rel="noopener" className="hover:text-text">
								More tools
							</a>
						</>
					)}
					{supportUrl && (
						<>
							{SEP}
							<a href={supportUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 hover:text-text">
								<Heart size={10} aria-hidden="true" /> Support
							</a>
						</>
					)}
				</div>
				{supportUrl && (
					<span className="text-faint">Free and open source — kept going by people who chip in.</span>
				)}
				<span className="text-faint">(c) {year} Ewan Croft | AGPL-3.0</span>
				{showAtprotoNotice && (
					<span className="max-w-[60ch] text-center text-[0.62rem] leading-relaxed opacity-55">
						“AT Protocol” and “atproto” are trademarks of Bluesky Social PBC. {name} is an independent
						project, not affiliated with or endorsed by Bluesky Social PBC. See the{" "}
						<a
							href="https://atproto.com/about/trademarks/atproto-trademark-policy"
							target="_blank"
							rel="noopener"
							className="underline underline-offset-2"
						>
							trademark policy
						</a>
						.
					</span>
				)}
			</footer>
		</div>
	);
}

/** Fonts used by the landing layout. Add these to the app's <head>. */
export const LANDING_FONTS_HREF =
	"https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap";
