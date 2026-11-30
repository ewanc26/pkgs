import type { ReactNode } from "react";

export interface InternalCardProps {
	href?: string;
	target?: string;
	rel?: string;
	onClick?: () => void;
	className?: string;
	ariaLabel?: string;
	children?: ReactNode;
}

const BASE =
	"flex items-start gap-3 rounded-lg bg-canvas-200 p-4 transition-colors hover:bg-canvas-300 dark:bg-canvas-800 dark:hover:bg-canvas-700 self-start";

/** Lightweight tile: a link, a button, or a static region, depending on props. */
export function InternalCard({
	href,
	target = "_blank",
	rel = "noopener noreferrer",
	onClick,
	className = "",
	ariaLabel,
	children,
}: InternalCardProps) {
	const classes = `${BASE} ${className}`;
	if (href) {
		return (
			<a href={href} target={target} rel={rel} className={classes} aria-label={ariaLabel}>
				{children}
			</a>
		);
	}
	if (onClick) {
		return (
			<button type="button" onClick={onClick} className={classes} aria-label={ariaLabel}>
				{children}
			</button>
		);
	}
	return (
		<div className={classes} role={ariaLabel ? "region" : undefined} aria-label={ariaLabel}>
			{children}
		</div>
	);
}
