import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

export interface Badge {
	text: string;
	color?: "mint" | "sage" | "jade" | "ink";
	variant?: "solid" | "soft";
}

export interface CardProps {
	variant?: "default" | "elevated" | "flat" | "button" | "outline";
	padding?: "sm" | "md" | "lg" | "none";
	interactive?: boolean;
	href?: string;
	target?: string;
	rel?: string;
	showExternalIcon?: boolean;
	badges?: Badge[];
	loading?: boolean;
	error?: boolean;
	errorMessage?: string;
	className?: string;
	ariaLabel?: string;
	children?: ReactNode;
	skeleton?: ReactNode;
}

const VARIANT: Record<NonNullable<CardProps["variant"]>, string> = {
	default: "bg-canvas-100 dark:bg-canvas-900 shadow-md",
	elevated: "bg-canvas-100 dark:bg-canvas-900 shadow-lg hover:shadow-xl",
	flat: "bg-canvas-200 dark:bg-canvas-800",
	button:
		"bg-canvas-200 dark:bg-canvas-800 hover:bg-canvas-300 dark:hover:bg-canvas-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600",
	outline:
		"bg-transparent border-2 border-canvas-300 dark:border-canvas-700 hover:border-primary-400 dark:hover:border-primary-600",
};

const PADDING: Record<NonNullable<CardProps["padding"]>, string> = {
	none: "",
	sm: "p-4",
	md: "p-6",
	lg: "p-8",
};

function badgeClasses(badge: Badge): string {
	const soft = badge.variant === "soft";
	const base = soft ? "px-2 py-0.5 text-xs font-medium rounded" : "px-2 py-0.5 text-xs font-semibold uppercase rounded";
	const color = {
		mint: soft
			? "bg-secondary-100 text-secondary-800 dark:bg-secondary-900 dark:text-secondary-200"
			: "bg-secondary-500 text-white dark:bg-secondary-600",
		sage: soft
			? "bg-primary-100 text-primary-800 dark:bg-primary-900 dark:text-primary-200"
			: "bg-primary-500 text-white dark:bg-primary-600",
		jade: soft
			? "bg-accent-100 text-accent-800 dark:bg-accent-900 dark:text-accent-200"
			: "bg-accent-500 text-white dark:bg-accent-600",
		ink: soft
			? "bg-ink-100 text-ink-800 dark:bg-ink-800 dark:text-ink-100"
			: "bg-ink-700 text-white dark:bg-ink-300 dark:text-ink-900",
	}[badge.color ?? "ink"];
	return `${base} ${color}`;
}

/** Surface shell with loading, error, link and badge states. */
export function Card({
	variant = "default",
	padding = "md",
	interactive = false,
	href,
	target = "_blank",
	rel = "noopener noreferrer",
	showExternalIcon = false,
	badges = [],
	loading = false,
	error = false,
	errorMessage = "Something went wrong",
	className = "",
	ariaLabel,
	children,
	skeleton,
}: CardProps) {
	const isLink = Boolean(href);
	const classes = [
		"rounded-xl transition-all duration-300",
		VARIANT[variant],
		PADDING[padding],
		interactive || isLink ? "cursor-pointer" : "",
		className,
	].join(" ");

	if (loading) {
		return (
			<div className={`${classes} animate-pulse`} aria-label="Loading content" role="status">
				{skeleton ?? (
					<div className="space-y-3">
						<div className="h-4 w-3/4 rounded bg-canvas-300 dark:bg-canvas-700" />
						<div className="h-4 w-full rounded bg-canvas-300 dark:bg-canvas-700" />
						<div className="h-4 w-5/6 rounded bg-canvas-300 dark:bg-canvas-700" />
					</div>
				)}
				<span className="sr-only">Loading...</span>
			</div>
		);
	}

	if (error) {
		return (
			<div
				className={`${classes} border-2 border-red-300 bg-red-50 dark:border-red-700 dark:bg-red-900/20`}
				role="alert"
				aria-live="polite"
			>
				<p className="text-red-600 dark:text-red-400">{errorMessage}</p>
			</div>
		);
	}

	const body = (
		<>
			{badges.length > 0 && (
				<div className="mb-3 flex flex-wrap items-center gap-2">
					{badges.map((badge) => (
						<span key={badge.text} className={badgeClasses(badge)}>
							{badge.text}
						</span>
					))}
				</div>
			)}
			{children}
		</>
	);

	if (isLink) {
		return (
			<a href={href} target={target} rel={rel} className={`${classes} group`} aria-label={ariaLabel ?? `Link to ${href}`}>
				<div className="flex items-start justify-between gap-3">
					<div className="flex-1">{body}</div>
					{showExternalIcon && (
						<ExternalLink
							aria-hidden="true"
							className="h-4 w-4 shrink-0 text-ink-700 transition-colors group-hover:text-primary-600 dark:text-ink-200 dark:group-hover:text-primary-400"
						/>
					)}
				</div>
			</a>
		);
	}

	return (
		<div className={classes} role={ariaLabel ? "region" : undefined} aria-label={ariaLabel}>
			{body}
		</div>
	);
}
